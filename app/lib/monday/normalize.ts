import type { MondayColumn, MondayItem } from "./client";

export interface RawRecord {
  itemId: string;
  itemName: string;
  fields: Record<string, string | null>; // column title -> text value
}

/** Combine an items_page + columns response into title-keyed raw records. */
export function toRawRecords(
  items: MondayItem[],
  columns: MondayColumn[]
): RawRecord[] {
  const idToTitle: Record<string, string> = {};
  for (const c of columns) idToTitle[c.id] = c.title;

  return items.map((item) => {
    const fields: Record<string, string | null> = {};
    for (const cv of item.column_values) {
      const title = idToTitle[cv.id];
      if (!title) continue;
      const text = cv.text?.trim();
      fields[title] = text ? text : null;
    }
    return { itemId: item.id, itemName: item.name, fields };
  });
}

/**
 * The source data contains rows that are duplicate header rows accidentally
 * embedded as data (e.g. a row whose "Deal Status" field literally reads
 * "Deal Status"). These aren't real records — flag and exclude them.
 */
export function isHeaderJunkRow(record: RawRecord): boolean {
  let matches = 0;
  for (const [title, value] of Object.entries(record.fields)) {
    if (value && value === title) matches++;
  }
  return matches >= 2;
}

const KNOWN_SECTORS = ["Mining", "Renewables", "Railways", "Powerline", "Infrastructure"];
const SECTOR_ALIASES: Record<string, string> = {
  Construction: "Infrastructure",
};

/** Canonicalizes a raw sector string; flags anything outside Skylark's five core sectors. */
export function normalizeSector(raw: string | null): {
  sector: string;
  isCoreSector: boolean;
} {
  if (!raw) return { sector: "Unspecified", isCoreSector: false };
  const mapped = SECTOR_ALIASES[raw] ?? raw;
  return { sector: mapped, isCoreSector: KNOWN_SECTORS.includes(mapped) };
}

export function parseNumber(raw: string | null): number | null {
  if (!raw) return null;
  const cleaned = raw.replace(/,/g, "").trim();
  const n = parseFloat(cleaned);
  return Number.isFinite(n) ? n : null;
}

/** Fields like "5360 HA" or "59.33" — split leading numeric magnitude from a trailing unit. */
export function parseQuantity(raw: string | null): {
  quantity: number | null;
  unit: string | null;
} {
  if (!raw) return { quantity: null, unit: null };
  const match = raw.trim().match(/^([\d,.]+)\s*([A-Za-z%]*)$/);
  if (!match) return { quantity: null, unit: raw };
  return {
    quantity: parseFloat(match[1].replace(/,/g, "")),
    unit: match[2] || null,
  };
}

export function parseDate(raw: string | null): string | null {
  if (!raw) return null;
  const d = new Date(raw);
  return Number.isNaN(d.getTime()) ? null : raw;
}

const DEAL_STATUS_VALUES = ["Won", "Dead", "Open", "On Hold"];
const CLOSURE_PROBABILITY_VALUES = ["High", "Medium", "Low"];

export interface NormalizedDeal {
  itemId: string;
  dealName: string;
  ownerCode: string | null;
  clientCode: string | null;
  status: string; // one of DEAL_STATUS_VALUES, or "Unknown"
  closeDate: string | null;
  closureProbability: string; // High/Medium/Low/Unknown
  dealValue: number | null;
  tentativeCloseDate: string | null;
  dealStage: string | null;
  productDeal: string | null;
  sector: string;
  isCoreSector: boolean;
  createdDate: string | null;
  dataQualityNotes: string[];
}

export function normalizeDeal(record: RawRecord): NormalizedDeal | null {
  if (isHeaderJunkRow(record)) return null;
  const f = record.fields;
  const notes: string[] = [];

  const rawStatus = f["Deal Status"];
  const status = rawStatus && DEAL_STATUS_VALUES.includes(rawStatus) ? rawStatus : "Unknown";
  if (rawStatus && status === "Unknown") notes.push(`Unrecognized Deal Status value: "${rawStatus}"`);
  if (!rawStatus) notes.push("Missing Deal Status");

  const rawProb = f["Closure Probability"];
  const closureProbability =
    rawProb && CLOSURE_PROBABILITY_VALUES.includes(rawProb) ? rawProb : "Unknown";

  const dealValue = parseNumber(f["Deal Value (INR)"]);
  if (dealValue === null) notes.push("Missing deal value");

  const { sector, isCoreSector } = normalizeSector(f["Sector"]);
  if (!isCoreSector) notes.push(`Sector "${sector}" is outside Skylark's five core sectors`);

  if (!f["Owner Code"]) notes.push("Missing owner code");

  return {
    itemId: record.itemId,
    dealName: record.itemName,
    ownerCode: f["Owner Code"],
    clientCode: f["Client Code"],
    status,
    closeDate: parseDate(f["Close Date"]),
    closureProbability,
    dealValue,
    tentativeCloseDate: parseDate(f["Tentative Close Date"]),
    dealStage: f["Deal Stage"],
    productDeal: f["Product Deal"],
    sector,
    isCoreSector,
    createdDate: parseDate(f["Created Date"]),
    dataQualityNotes: notes,
  };
}

export interface NormalizedWorkOrder {
  itemId: string;
  dealName: string;
  customerCode: string | null;
  serialNo: string | null;
  natureOfWork: string | null;
  executionStatus: string | null;
  woStatus: string | null;
  billingStatus: string | null;
  invoiceStatus: string | null;
  ownerCode: string | null;
  sector: string;
  isCoreSector: boolean;
  typeOfWork: string | null;
  probableStartDate: string | null;
  probableEndDate: string | null;
  amountExclGst: number | null;
  amountInclGst: number | null;
  billedValueInclGst: number | null;
  collectedAmountInclGst: number | null;
  amountReceivable: number | null;
  dataQualityNotes: string[];
}

export function normalizeWorkOrder(record: RawRecord): NormalizedWorkOrder | null {
  if (isHeaderJunkRow(record)) return null;
  const f = record.fields;
  const notes: string[] = [];

  const { sector, isCoreSector } = normalizeSector(f["Sector"]);
  if (!isCoreSector) notes.push(`Sector "${sector}" is outside Skylark's five core sectors`);

  const amountReceivable = parseNumber(f["Amount Receivable (INR)"]);
  if (amountReceivable !== null && amountReceivable < 0) {
    notes.push(`Negative amount receivable (${amountReceivable}) — likely a billing data anomaly`);
  }

  if (!f["Execution Status"]) notes.push("Missing execution status");
  if (!f["Owner Code"]) notes.push("Missing owner/BD-KAM code");

  return {
    itemId: record.itemId,
    dealName: record.itemName,
    customerCode: f["Customer Code"],
    serialNo: f["Serial No"],
    natureOfWork: f["Nature of Work"],
    executionStatus: f["Execution Status"],
    woStatus: f["WO Status"],
    billingStatus: f["Billing Status"],
    invoiceStatus: f["Invoice Status"],
    ownerCode: f["Owner Code"],
    sector,
    isCoreSector,
    typeOfWork: f["Type of Work"],
    probableStartDate: parseDate(f["Probable Start Date"]),
    probableEndDate: parseDate(f["Probable End Date"]),
    amountExclGst: parseNumber(f["Amount Excl GST (INR)"]),
    amountInclGst: parseNumber(f["Amount Incl GST (INR)"]),
    billedValueInclGst: parseNumber(f["Billed Value Incl GST (INR)"]),
    collectedAmountInclGst: parseNumber(f["Collected Amount Incl GST (INR)"]),
    amountReceivable,
    dataQualityNotes: notes,
  };
}
