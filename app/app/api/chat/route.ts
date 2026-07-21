import { NextRequest, NextResponse } from "next/server";
import { runAgent, type ChatMessage } from "@/lib/agent/run";

export async function POST(req: NextRequest) {
  const body = await req.json();
  const messages = body.messages as ChatMessage[];

  if (!Array.isArray(messages) || messages.length === 0) {
    return NextResponse.json({ error: "messages[] is required" }, { status: 400 });
  }

  try {
    const reply = await runAgent(messages);
    return NextResponse.json({ reply });
  } catch (err) {
    console.error("Agent error:", err);
    const message = err instanceof Error ? err.message : "Unknown error";
    return NextResponse.json(
      { error: `Agent failed: ${message}` },
      { status: 500 }
    );
  }
}
