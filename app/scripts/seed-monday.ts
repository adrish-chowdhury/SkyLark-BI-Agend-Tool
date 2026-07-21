/**
 * One-time setup script: creates the "Deals Pipeline" and "Work Orders"
 * boards on monday.com and imports the raw extracted data as items.
 *
 * This is the ONLY place in the project that writes to monday.com — the
 * running app is strictly read-only. Run once via:
 *   npm run seed
 *
 * Raw values (typos, blanks, duplicate-header junk rows) are imported
 * as-is; see lib/monday/schema.ts for why categorical fields are plain
 * text columns rather than native Status columns.
 */
import fs from "node:fs";
import path from "node:path";
import dotenv from "dotenv";
dotenv.config({ path: path.resolve(__dirname, "../.env.local") });
import { mondayRequest } from "../lib/monday/client";
import {
  DEALS_COLUMNS,
  DEALS_ITEM_NAME_KEY,
  WO_COLUMNS,
  WO_ITEM_NAME_KEY,
  type ColumnDef,
} from "../lib/monday/schema";

const DATA_DIR = path.resolve(__dirname, "../../data");
const ENV_PATH = path.resolve(__dirname, "../.env.local");
const DELAY_MS = 150;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function createBoard(name: string): Promise<string> {
  const data = await mondayRequest<{ create_board: { id: string } }>(
    `mutation ($name: String!) {
      create_board(board_name: $name, board_kind: public) { id }
    }`,
    { name }
  );
  return data.create_board.id;
}

async function createColumn(
  boardId: string,
  title: string,
  columnType: "text" | "date" | "numbers"
): Promise<string> {
  const data = await mondayRequest<{ create_column: { id: string } }>(
    `mutation ($boardId: ID!, $title: String!, $columnType: ColumnType!) {
      create_column(board_id: $boardId, title: $title, column_type: $columnType) { id }
    }`,
    { boardId, title, columnType }
  );
  return data.create_column.id;
}

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/**
 * The source data contains rows that are duplicate header rows accidentally
 * embedded as data (e.g. a row whose "Close Date (A)" field literally reads
 * "Close Date (A)"). Text columns tolerate any string, but monday's typed
 * date/numbers columns reject non-date/non-numeric values outright and fail
 * the whole import. Those specific junk values are dropped at import time
 * (left blank) rather than pre-cleaned out of the source row entirely — the
 * rest of the row's text fields still carry the junk so the read-time
 * isHeaderJunkRow() detector (lib/monday/normalize.ts) can flag the row.
 */
function buildColumnValues(
  record: Record<string, unknown>,
  columns: ColumnDef[],
  columnIds: Record<string, string>
): Record<string, unknown> {
  const values: Record<string, unknown> = {};
  for (const col of columns) {
    const raw = record[col.key];
    if (raw === null || raw === undefined || raw === "") continue;
    const id = columnIds[col.key];
    if (col.kind === "date") {
      if (typeof raw === "string" && ISO_DATE_RE.test(raw)) {
        values[id] = { date: raw };
      }
    } else if (col.kind === "numbers") {
      const n = typeof raw === "number" ? raw : parseFloat(String(raw).replace(/,/g, ""));
      if (Number.isFinite(n)) {
        values[id] = String(n);
      }
    } else {
      values[id] = String(raw);
    }
  }
  return values;
}

async function seedBoard(
  boardTitle: string,
  jsonFile: string,
  itemNameKey: string,
  columns: ColumnDef[]
): Promise<{ boardId: string; count: number }> {
  console.log(`\n=== Creating board: ${boardTitle} ===`);
  const boardId = await createBoard(boardTitle);
  console.log(`Board created: ${boardId}`);

  const columnIds: Record<string, string> = {};
  for (const col of columns) {
    const id = await createColumn(boardId, col.title, col.kind);
    columnIds[col.key] = id;
    console.log(`  column "${col.title}" -> ${id}`);
    await sleep(DELAY_MS);
  }

  const records: Record<string, unknown>[] = JSON.parse(
    fs.readFileSync(path.join(DATA_DIR, jsonFile), "utf-8")
  );

  let count = 0;
  for (const record of records) {
    const itemName = (record[itemNameKey] as string) || "(unnamed)";
    const columnValues = buildColumnValues(record, columns, columnIds);
    await mondayRequest(
      `mutation ($boardId: ID!, $itemName: String!, $columnValues: JSON!) {
        create_item(board_id: $boardId, item_name: $itemName, column_values: $columnValues) { id }
      }`,
      { boardId, itemName, columnValues: JSON.stringify(columnValues) }
    );
    count++;
    if (count % 25 === 0) console.log(`  ...${count}/${records.length} items`);
    await sleep(DELAY_MS);
  }
  console.log(`Done: ${count} items created on "${boardTitle}" (${boardId})`);
  return { boardId, count };
}

function persistBoardIds(dealsBoardId: string, woBoardId: string) {
  let env = fs.existsSync(ENV_PATH) ? fs.readFileSync(ENV_PATH, "utf-8") : "";
  const setVar = (content: string, key: string, value: string) => {
    const line = `${key}=${value}`;
    const re = new RegExp(`^${key}=.*$`, "m");
    return re.test(content) ? content.replace(re, line) : content + `\n${line}`;
  };
  env = setVar(env, "MONDAY_DEALS_BOARD_ID", dealsBoardId);
  env = setVar(env, "MONDAY_WORK_ORDERS_BOARD_ID", woBoardId);
  fs.writeFileSync(ENV_PATH, env);
  console.log(`\nWrote board IDs to ${ENV_PATH}`);
}

async function main() {
  const deals = await seedBoard(
    "Deals Pipeline",
    "deals.json",
    DEALS_ITEM_NAME_KEY,
    DEALS_COLUMNS
  );
  const workOrders = await seedBoard(
    "Work Orders",
    "work_orders.json",
    WO_ITEM_NAME_KEY,
    WO_COLUMNS
  );
  persistBoardIds(deals.boardId, workOrders.boardId);
  console.log("\nSeed complete.");
}

main().catch((err) => {
  console.error("Seed failed:", err);
  process.exit(1);
});
