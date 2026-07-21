import { fetchBoardItems } from "./client";
import { toRawRecords, normalizeDeal, normalizeWorkOrder, type NormalizedDeal, type NormalizedWorkOrder } from "./normalize";

// Short TTL cache: keeps the app responsive across a multi-turn conversation
// without hammering monday.com on every message, while staying "dynamic" —
// data is never read from the original CSVs/xlsx, only ever from monday.com.
const TTL_MS = 90_000;

interface CacheEntry<T> {
  data: T[];
  fetchedAt: number;
}

let dealsCache: CacheEntry<NormalizedDeal> | null = null;
let woCache: CacheEntry<NormalizedWorkOrder> | null = null;

export async function getDeals(forceRefresh = false): Promise<{ deals: NormalizedDeal[]; fetchedAt: number; skippedJunkRows: number }> {
  if (!forceRefresh && dealsCache && Date.now() - dealsCache.fetchedAt < TTL_MS) {
    return { deals: dealsCache.data, fetchedAt: dealsCache.fetchedAt, skippedJunkRows: 0 };
  }
  const boardId = process.env.MONDAY_DEALS_BOARD_ID;
  if (!boardId) throw new Error("MONDAY_DEALS_BOARD_ID is not set.");
  const { columns, items } = await fetchBoardItems(boardId);
  const raw = toRawRecords(items, columns);
  const normalized = raw.map(normalizeDeal);
  const deals = normalized.filter((d): d is NormalizedDeal => d !== null);
  const skippedJunkRows = normalized.length - deals.length;
  dealsCache = { data: deals, fetchedAt: Date.now() };
  return { deals, fetchedAt: dealsCache.fetchedAt, skippedJunkRows };
}

export async function getWorkOrders(forceRefresh = false): Promise<{ workOrders: NormalizedWorkOrder[]; fetchedAt: number; skippedJunkRows: number }> {
  if (!forceRefresh && woCache && Date.now() - woCache.fetchedAt < TTL_MS) {
    return { workOrders: woCache.data, fetchedAt: woCache.fetchedAt, skippedJunkRows: 0 };
  }
  const boardId = process.env.MONDAY_WORK_ORDERS_BOARD_ID;
  if (!boardId) throw new Error("MONDAY_WORK_ORDERS_BOARD_ID is not set.");
  const { columns, items } = await fetchBoardItems(boardId);
  const raw = toRawRecords(items, columns);
  const normalized = raw.map(normalizeWorkOrder);
  const workOrders = normalized.filter((w): w is NormalizedWorkOrder => w !== null);
  const skippedJunkRows = normalized.length - workOrders.length;
  woCache = { data: workOrders, fetchedAt: Date.now() };
  return { workOrders, fetchedAt: woCache.fetchedAt, skippedJunkRows };
}
