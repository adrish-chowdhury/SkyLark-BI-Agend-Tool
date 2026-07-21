# Skylark AI Agent

A conversational business-intelligence agent for Skylark Drones' `monday.com` boards (Deals Pipeline + Work Orders). Built for the Skylark Drones campus recruitment technical assignment.

**Live demo:** https://app-one-eosin-85.vercel.app

## Architecture

```
┌─────────────┐   POST /api/chat    ┌──────────────────────┐   tool call   ┌───────────────────────┐
│  Chat UI     │ ──────────────────▶ │  Next.js API route   │ ────────────▶ │  Groq / gpt-oss-120b     │
│  (app/page)  │ ◀────────────────── │  lib/agent/run.ts    │ ◀──────────── │  function-calling loop │
└─────────────┘     { reply }        └──────────┬───────────┘   tool result └───────────────────────┘
                                                  │
                                     lib/agent/tools.ts (filter + aggregate)
                                                  │
                                     lib/monday/cache.ts (90s in-memory cache)
                                                  │
                                     lib/monday/normalize.ts (clean + flag data quality)
                                                  │
                                     lib/monday/client.ts (GraphQL, read-only queries)
                                                  │
                                                  ▼
                                          monday.com API v2
                                    (Deals Pipeline / Work Orders boards)
```

- **Frontend** — a single-page chat UI (`app/page.tsx`), no external chat framework.
- **Agent loop** (`lib/agent/run.ts`) — Groq (`groq-sdk`, `openai/gpt-oss-120b`) with 4 function declarations (`get_deals`, `get_work_orders`, `generate_leadership_summary`, `get_board_schema`), looped until the model stops requesting function calls. The system instruction tells the agent to always call a tool for quantitative claims, cite data-quality caveats, and ask clarifying questions only when a question is genuinely ambiguous.
- **Tools** (`lib/agent/tools.ts`) — filter and **aggregate deterministically in code** (sums, group-bys, counts). The LLM is only asked to narrate pre-computed numbers, never to do arithmetic over raw rows — this is the single biggest reliability lever in the whole design.
- **Normalization** (`lib/monday/normalize.ts`) — turns raw monday.com column text into typed records, canonicalizes sector labels, flags missing/anomalous values, and drops duplicate-header junk rows that exist in the source data (see Decision Log).
- **monday.com client** (`lib/monday/client.ts`) — thin GraphQL wrapper. The running app only ever sends `query` operations — never mutations. It never reads the original CSV/xlsx files; every answer is fetched from monday.com at request time, through a 90-second in-memory cache (see Decision Log for why).
- **Seed script** (`scripts/seed-monday.ts`) — the *only* place in the repo that writes to monday.com. One-time setup: creates the two boards, their columns, and imports the raw (deliberately uncleaned) data as items.

## Setup

### 1. monday.com

1. Create a monday.com account (free trial is enough).
2. Generate a personal API token: profile avatar → **Developers** → **API token** → Show/Copy.
   - Note: this token has full read+write access to your account — monday.com does not offer a UI-level read-only personal token. The app enforces read-only behavior in code instead (see Decision Log).
3. Put the token in `.env.local` (see below). Leave `MONDAY_DEALS_BOARD_ID` / `MONDAY_WORK_ORDERS_BOARD_ID` blank — the seed script fills them in.

### 2. Environment variables

Create `app/.env.local`:

```
MONDAY_API_TOKEN=your-monday-personal-api-token
GROQ_API_KEY=your-groq-api-key
MONDAY_DEALS_BOARD_ID=
MONDAY_WORK_ORDERS_BOARD_ID=
```

Get a Groq API key at [console.groq.com/keys](https://console.groq.com/keys).

### 3. Install and seed

```bash
cd app
npm install
npm run seed      # one-time: creates both boards on monday.com and imports data
```

The seed script reads `../data/deals.json` and `../data/work_orders.json` (extracted once from the original xlsx files — see `data/extract.py`) and writes the two board IDs back into `.env.local` automatically.

### 4. Run

```bash
npm run dev        # http://localhost:3000
```

### 5. Deploy (Vercel)

```bash
npx vercel --prod
```

Set `MONDAY_API_TOKEN`, `GROQ_API_KEY`, `MONDAY_DEALS_BOARD_ID`, `MONDAY_WORK_ORDERS_BOARD_ID` as environment variables in the Vercel project settings (never commit `.env.local`).

## Project layout

```
app/
  app/
    page.tsx            chat UI
    api/chat/route.ts   POST endpoint driving the agent loop
  lib/
    monday/
      client.ts         GraphQL client (read-only at runtime)
      schema.ts          board/column definitions shared by seed + normalize
      normalize.ts       raw monday.com data -> typed, cleaned records
      cache.ts            90s in-memory cache per board
    agent/
      tools.ts            filtering + deterministic aggregation
      run.ts               Groq function-calling loop + system prompt
  scripts/
    seed-monday.ts        one-time board creation + data import (the only writer)
data/
  extract.py               one-time xlsx -> JSON extraction (dev-only, not read by the app)
  deals.json / work_orders.json   seed input for scripts/seed-monday.ts
```

See `../DECISION_LOG.md` for assumptions, trade-offs, and interpretation notes.
