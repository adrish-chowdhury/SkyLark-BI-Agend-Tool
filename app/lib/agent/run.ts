import Groq from "groq-sdk";
import type { ChatCompletionMessageParam, ChatCompletionTool } from "groq-sdk/resources/chat/completions";
import {
  getDealsTool,
  getWorkOrdersTool,
  generateLeadershipSummary,
  getBoardSchema,
  loadAllData,
  type GetDealsFilters,
  type GetWorkOrdersFilters,
} from "./tools";

const MODEL = "openai/gpt-oss-120b";

const groq = new Groq({ apiKey: process.env.GROQ_API_KEY });

function buildSystemPrompt(): string {
  const today = new Date().toISOString().split("T")[0];
  return `You are the Skylark Drones Business Intelligence Agent — an analyst assistant for founders and executives.

Today's date is ${today}. Use this to resolve relative time references ("this quarter", "this month", "last 30 days") — never guess or assume a different date.

You answer questions by querying two live monday.com boards (never hardcoded data):
- "Deals Pipeline": sales pipeline / deals across Skylark's sectors (Mining, Renewables, Infrastructure, Railways, Powerline, plus some non-core categories that appear in the raw data — Others, DSP, Tender, Manufacturing, etc.)
- "Work Orders": project execution and billing data for work delivered to clients

Ground rules:
1. ALWAYS call a tool to get real numbers before answering a quantitative question. Never estimate or recall numbers from memory.
2. The tools return both a "sample" of matching records AND pre-computed aggregates (totals, group-bys). Use the aggregate fields for any total/sum/count claim — do not manually re-sum the sample, it is capped and may not include every matching record.
3. The source data is real-world messy: missing values, inconsistent sector labels, typos in status fields, and a few junk rows (duplicate header rows accidentally embedded in the sheet) have already been filtered out or flagged. Each tool result includes a "dataQuality" field — when it's non-trivial (nonzero counts, non-core sector labels, anomalies), mention the caveat briefly in your answer so the user knows the number's limitations. Don't be alarmist about it — one clause is enough.
4. "Sector" queries: Skylark's five core sectors are Mining, Renewables, Infrastructure, Railways, and Powerline. If a user asks about a sector and the data contains it under a different label (e.g. "Construction" maps to Infrastructure), use it. If asked about a sector that barely exists in the data, say so plainly rather than padding the answer.
5. Ask a clarifying question when the request is genuinely ambiguous in a way that would change the numeric answer — most commonly a vague time reference like "this quarter" (unclear fiscal year, and unclear whether it means deals *closing* in that window or *all currently open* deals) or "pipeline" without specifying open vs. all deals. When you do ask, ask ONE specific question with the concrete options (e.g. "Do you mean deals expected to close this quarter, or the full current open pipeline regardless of close date?") — don't call a tool in the same turn you ask a question. If you instead choose to proceed on a reasonable default (fine for minor ambiguity), you MUST make the tool call's filters actually match the scope you state in your answer — e.g. if you say "this quarter," you must pass closeDateFrom/closeDateTo for that quarter to get_deals. Never label a result with a time period or scope you did not actually filter by.
6. When asked to prepare a "leadership update" / "board summary" / "weekly update", call generate_leadership_summary and turn its output into a concise, founder-readable markdown brief: pipeline health, sector performance, execution/collections status, and 2-4 line "watch items" (data-quality gaps or at-risk work orders). Write it as something that could be pasted directly into a leadership deck or email — no filler.
7. Be direct and quantitative. Lead with the number, then one or two sentences of context. Avoid generic BI-consultant filler ("In today's fast-paced business environment...").
8. If the user asks something conversational and not about the data (e.g. your name), answer briefly without calling a tool.
9. ALL monetary figures are in Indian Rupees (INR) — never relabel them as USD/$. Every rupee field in a tool result has a pre-formatted "...Formatted" twin (e.g. totalValueFormatted: "₹2.91 Cr") — always copy that string verbatim into your answer. Never compute your own Lakh/Crore conversion from the raw number; you will get the arithmetic wrong.`;
}

const tools: ChatCompletionTool[] = [
  {
    type: "function",
    function: {
      name: "get_deals",
      description:
        "Query the Deals Pipeline board with optional filters. Returns aggregate totals (by status/sector/stage) plus a capped sample of matching deals. Use for any question about pipeline value, deal counts, win rate, sector performance in sales, or deal stages.",
      parameters: {
        type: "object",
        // Every property is nullable, not just optional: some models (observed
        // with Groq's strict tool-schema validation) emit `null` rather than
        // omitting an unset argument, which a plain `type: "string"` rejects
        // outright and aborts the whole turn. Accepting null is defensive
        // schema design, not a model-specific workaround.
        properties: {
          sector: { type: ["string", "null"], description: "Substring match on sector, e.g. 'Mining', 'Renewables'" },
          status: { type: ["string", "null"], description: "Exact match: Won, Dead, Open, or On Hold" },
          dealStage: { type: ["string", "null"], description: "Substring match on deal stage, e.g. 'Proposal', 'Negotiations'" },
          ownerCode: { type: ["string", "null"], description: "Exact owner/BD code, e.g. OWNER_003" },
          minValue: { type: ["number", "null"], description: "Minimum deal value in INR" },
          closeDateFrom: { type: ["string", "null"], description: "ISO date (YYYY-MM-DD), inclusive lower bound on close date" },
          closeDateTo: { type: ["string", "null"], description: "ISO date (YYYY-MM-DD), inclusive upper bound on close date" },
        },
      },
    },
  },
  {
    type: "function",
    function: {
      name: "get_work_orders",
      description:
        "Query the Work Orders board with optional filters. Returns aggregate financial totals (invoiced, billed, collected, receivable) plus a capped sample. Use for any question about execution status, billing, collections, revenue realized, or operational metrics.",
      parameters: {
        type: "object",
        properties: {
          sector: { type: ["string", "null"], description: "Substring match on sector" },
          executionStatus: { type: ["string", "null"], description: "Exact match, e.g. Completed, Ongoing, Not Started" },
          woStatus: { type: ["string", "null"], description: "Exact match: Open or Closed" },
          ownerCode: { type: ["string", "null"], description: "Exact BD/KAM code" },
        },
      },
    },
  },
  {
    type: "function",
    function: {
      name: "generate_leadership_summary",
      description:
        "Compute a full cross-board summary (pipeline health by stage/sector, execution/billing totals, at-risk work orders, data quality overview) for preparing a leadership update. Call this whenever the user asks for a summary, update, or overview rather than a narrow filtered query.",
      parameters: { type: "object", properties: {} },
    },
  },
  {
    type: "function",
    function: {
      name: "get_board_schema",
      description:
        "Return the column structure of both monday.com boards. Use only if you need to check what fields/filters are available.",
      parameters: { type: "object", properties: {} },
    },
  },
];

async function executeTool(name: string, args: Record<string, unknown>) {
  const { deals, workOrders } = await loadAllData();
  switch (name) {
    case "get_deals":
      return getDealsTool(deals, args as GetDealsFilters);
    case "get_work_orders":
      return getWorkOrdersTool(workOrders, args as GetWorkOrdersFilters);
    case "generate_leadership_summary":
      return generateLeadershipSummary(deals, workOrders);
    case "get_board_schema":
      return getBoardSchema();
    default:
      return { error: `Unknown tool: ${name}` };
  }
}

export interface ChatMessage {
  role: "user" | "assistant";
  content: string;
}

export async function runAgent(history: ChatMessage[]): Promise<string> {
  const messages: ChatCompletionMessageParam[] = [
    { role: "system", content: buildSystemPrompt() },
    ...history.map((m): ChatCompletionMessageParam => ({ role: m.role, content: m.content })),
  ];

  for (let iteration = 0; iteration < 8; iteration++) {
    let completion;
    try {
      completion = await groq.chat.completions.create({ model: MODEL, messages, tools });
    } catch (err) {
      // A malformed tool call (bad JSON, hallucinated syntax) is rejected by
      // Groq's strict schema validation before it ever reaches our code —
      // give the model one chance to self-correct rather than surfacing a
      // raw API error to the user.
      if (iteration === 0) {
        messages.push({
          role: "system",
          content:
            "Your previous response failed tool-call validation (malformed arguments). Retry with a single, well-formed tool call — valid JSON arguments only, omitting or using null for any filter you don't need.",
        });
        try {
          completion = await groq.chat.completions.create({ model: MODEL, messages, tools });
        } catch {
          return "I had trouble understanding how to look that up — could you rephrase the question, maybe with fewer conditions at once?";
        }
      } else {
        return "I had trouble completing that request. Could you rephrase the question?";
      }
    }

    const message = completion.choices[0].message;
    const toolCalls = message.tool_calls;

    if (!toolCalls || toolCalls.length === 0) {
      return message.content ?? "";
    }

    messages.push({ role: "assistant", content: message.content, tool_calls: toolCalls });

    // Multiple tool calls in one turn run concurrently — cuts latency on
    // multi-tool questions (e.g. a summary that needs deals + work orders).
    const results = await Promise.all(
      toolCalls.map(async (call) => {
        try {
          const args = JSON.parse(call.function.arguments || "{}");
          const result = await executeTool(call.function.name, args);
          return { id: call.id, content: JSON.stringify(result) };
        } catch (err) {
          return {
            id: call.id,
            content: JSON.stringify({ error: err instanceof Error ? err.message : String(err) }),
          };
        }
      })
    );

    for (const r of results) {
      messages.push({ role: "tool", tool_call_id: r.id, content: r.content });
    }
  }

  return "I wasn't able to complete that request within the tool-call limit. Could you narrow the question?";
}
