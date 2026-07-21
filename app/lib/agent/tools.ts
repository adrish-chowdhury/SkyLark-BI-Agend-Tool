import { getDeals, getWorkOrders } from "../monday/cache";
import type { NormalizedDeal, NormalizedWorkOrder } from "../monday/normalize";
import { DEALS_COLUMNS, WO_COLUMNS } from "../monday/schema";

/**
 * LLMs are unreliable at INR lakh/crore conversion arithmetic (observed:
 * Llama 3.3 70B turned ₹2.91 Cr into "₹290.84 Cr", a 10x error, when asked
 * to do the conversion itself). Every rupee amount below gets a pre-computed
 * "...Formatted" twin so the model only ever has to copy a string, never
 * compute one.
 */
export function formatINR(n: number): string {
  const abs = Math.abs(n);
  const sign = n < 0 ? "-" : "";
  if (abs >= 1e7) return `${sign}₹${(abs / 1e7).toFixed(2)} Cr`;
  if (abs >= 1e5) return `${sign}₹${(abs / 1e5).toFixed(2)} L`;
  return `${sign}₹${abs.toLocaleString("en-IN")}`;
}

function groupBy<T>(
  items: T[],
  keyFn: (item: T) => string,
  valueFn: (item: T) => number | null
): Record<string, { count: number; value: number; valueFormatted: string }> {
  const out: Record<string, { count: number; value: number; valueFormatted: string }> = {};
  for (const item of items) {
    const key = keyFn(item);
    const v = valueFn(item) ?? 0;
    if (!out[key]) out[key] = { count: 0, value: 0, valueFormatted: "" };
    out[key].count++;
    out[key].value += v;
  }
  for (const key of Object.keys(out)) {
    out[key].valueFormatted = formatINR(out[key].value);
  }
  return out;
}

const sum = (nums: (number | null)[]) => nums.reduce((a: number, b) => a + (b ?? 0), 0);

// ---------- get_deals ----------

export interface GetDealsFilters {
  sector?: string | null;
  status?: string | null;
  dealStage?: string | null;
  ownerCode?: string | null;
  minValue?: number | null;
  closeDateFrom?: string | null;
  closeDateTo?: string | null;
}

export function getDealsTool(all: NormalizedDeal[], filters: GetDealsFilters) {
  let matched = all;
  if (filters.sector) {
    const s = filters.sector.toLowerCase();
    matched = matched.filter((d) => d.sector.toLowerCase().includes(s));
  }
  if (filters.status) {
    const s = filters.status.toLowerCase();
    matched = matched.filter((d) => d.status.toLowerCase() === s);
  }
  if (filters.dealStage) {
    const s = filters.dealStage.toLowerCase();
    matched = matched.filter((d) => d.dealStage?.toLowerCase().includes(s));
  }
  if (filters.ownerCode) {
    matched = matched.filter((d) => d.ownerCode === filters.ownerCode);
  }
  if (filters.minValue !== undefined && filters.minValue !== null) {
    matched = matched.filter((d) => (d.dealValue ?? 0) >= filters.minValue!);
  }
  if (filters.closeDateFrom) {
    matched = matched.filter((d) => d.closeDate && d.closeDate >= filters.closeDateFrom!);
  }
  if (filters.closeDateTo) {
    matched = matched.filter((d) => d.closeDate && d.closeDate <= filters.closeDateTo!);
  }

  const missingValue = matched.filter((d) => d.dealValue === null).length;
  const nonCoreSectorDeals = matched.filter((d) => !d.isCoreSector);

  const totalValue = sum(matched.map((d) => d.dealValue));

  return {
    totalMatched: matched.length,
    totalValue,
    totalValueFormatted: formatINR(totalValue),
    byStatus: groupBy(matched, (d) => d.status, (d) => d.dealValue),
    bySector: groupBy(matched, (d) => d.sector, (d) => d.dealValue),
    byStage: groupBy(matched, (d) => d.dealStage ?? "Unspecified", (d) => d.dealValue),
    sample: matched
      .slice()
      .sort((a, b) => (b.dealValue ?? 0) - (a.dealValue ?? 0))
      .slice(0, 20),
    dataQuality: {
      recordsMissingValue: missingValue,
      recordsWithNonCoreSector: nonCoreSectorDeals.length,
      nonCoreSectorLabels: [...new Set(nonCoreSectorDeals.map((d) => d.sector))],
      note:
        "'sample' is capped at 20 rows sorted by deal value descending; use the aggregate fields (byStatus/bySector/byStage/totalValue) for accurate totals rather than summing the sample yourself. Every rupee figure has a pre-formatted '...Formatted' twin (e.g. totalValueFormatted) — always use that string verbatim rather than converting to Lakh/Crore yourself.",
    },
  };
}

// ---------- get_work_orders ----------

export interface GetWorkOrdersFilters {
  sector?: string | null;
  executionStatus?: string | null;
  woStatus?: string | null;
  ownerCode?: string | null;
}

export function getWorkOrdersTool(all: NormalizedWorkOrder[], filters: GetWorkOrdersFilters) {
  let matched = all;
  if (filters.sector) {
    const s = filters.sector.toLowerCase();
    matched = matched.filter((w) => w.sector.toLowerCase().includes(s));
  }
  if (filters.executionStatus) {
    const s = filters.executionStatus.toLowerCase();
    matched = matched.filter((w) => w.executionStatus?.toLowerCase() === s);
  }
  if (filters.woStatus) {
    const s = filters.woStatus.toLowerCase();
    matched = matched.filter((w) => w.woStatus?.toLowerCase() === s);
  }
  if (filters.ownerCode) {
    matched = matched.filter((w) => w.ownerCode === filters.ownerCode);
  }

  const negativeReceivable = matched.filter((w) => (w.amountReceivable ?? 0) < 0);
  const totalAmountInclGst = sum(matched.map((w) => w.amountInclGst));
  const totalBilledInclGst = sum(matched.map((w) => w.billedValueInclGst));
  const totalCollectedInclGst = sum(matched.map((w) => w.collectedAmountInclGst));
  const totalReceivable = sum(matched.map((w) => w.amountReceivable));

  return {
    totalMatched: matched.length,
    totalAmountInclGst,
    totalAmountInclGstFormatted: formatINR(totalAmountInclGst),
    totalBilledInclGst,
    totalBilledInclGstFormatted: formatINR(totalBilledInclGst),
    totalCollectedInclGst,
    totalCollectedInclGstFormatted: formatINR(totalCollectedInclGst),
    totalReceivable,
    totalReceivableFormatted: formatINR(totalReceivable),
    byExecutionStatus: groupBy(matched, (w) => w.executionStatus ?? "Unspecified", (w) => w.amountInclGst),
    bySector: groupBy(matched, (w) => w.sector, (w) => w.amountInclGst),
    sample: matched
      .slice()
      .sort((a, b) => (b.amountInclGst ?? 0) - (a.amountInclGst ?? 0))
      .slice(0, 20),
    dataQuality: {
      recordsMissingExecutionStatus: matched.filter((w) => !w.executionStatus).length,
      recordsWithNegativeReceivable: negativeReceivable.length,
      note:
        "Negative 'amount receivable' values indicate a likely billing data anomaly (overbilled vs. contracted amount), not a real negative debt. Every rupee figure has a pre-formatted '...Formatted' twin — always use that string verbatim rather than converting to Lakh/Crore yourself.",
    },
  };
}

// ---------- generate_leadership_summary ----------

export function generateLeadershipSummary(deals: NormalizedDeal[], workOrders: NormalizedWorkOrder[]) {
  const won = deals.filter((d) => d.status === "Won");
  const open = deals.filter((d) => d.status === "Open");
  const dead = deals.filter((d) => d.status === "Dead");
  const onHold = deals.filter((d) => d.status === "On Hold");

  const atRiskWorkOrders = workOrders.filter(
    (w) =>
      w.billingStatus?.toLowerCase() === "stuck" ||
      w.executionStatus?.toLowerCase().includes("pause") ||
      (w.amountReceivable ?? 0) < 0
  );

  const dealsDataQualityCount = deals.filter((d) => d.dataQualityNotes.length > 0).length;
  const woDataQualityCount = workOrders.filter((w) => w.dataQualityNotes.length > 0).length;

  const openValue = sum(open.map((d) => d.dealValue));
  const wonValue = sum(won.map((d) => d.dealValue));
  const deadValue = sum(dead.map((d) => d.dealValue));
  const onHoldValue = sum(onHold.map((d) => d.dealValue));
  const totalInvoicedInclGst = sum(workOrders.map((w) => w.amountInclGst));
  const totalCollectedInclGst = sum(workOrders.map((w) => w.collectedAmountInclGst));
  const totalReceivable = sum(workOrders.map((w) => w.amountReceivable));

  return {
    pipeline: {
      openValue,
      openValueFormatted: formatINR(openValue),
      openCount: open.length,
      wonValue,
      wonValueFormatted: formatINR(wonValue),
      wonCount: won.length,
      deadValue,
      deadValueFormatted: formatINR(deadValue),
      deadCount: dead.length,
      onHoldValue,
      onHoldValueFormatted: formatINR(onHoldValue),
      onHoldCount: onHold.length,
      openBySector: groupBy(open, (d) => d.sector, (d) => d.dealValue),
      openByStage: groupBy(open, (d) => d.dealStage ?? "Unspecified", (d) => d.dealValue),
    },
    execution: {
      totalInvoicedInclGst,
      totalInvoicedInclGstFormatted: formatINR(totalInvoicedInclGst),
      totalCollectedInclGst,
      totalCollectedInclGstFormatted: formatINR(totalCollectedInclGst),
      totalReceivable,
      totalReceivableFormatted: formatINR(totalReceivable),
      bySector: groupBy(workOrders, (w) => w.sector, (w) => w.amountInclGst),
      byExecutionStatus: groupBy(workOrders, (w) => w.executionStatus ?? "Unspecified", (w) => w.amountInclGst),
      atRiskCount: atRiskWorkOrders.length,
      atRiskSample: atRiskWorkOrders.slice(0, 10).map((w) => ({
        dealName: w.dealName,
        sector: w.sector,
        billingStatus: w.billingStatus,
        executionStatus: w.executionStatus,
        amountReceivable: w.amountReceivable,
        amountReceivableFormatted: formatINR(w.amountReceivable ?? 0),
      })),
    },
    dataQuality: {
      totalDeals: deals.length,
      dealsWithQualityIssues: dealsDataQualityCount,
      totalWorkOrders: workOrders.length,
      workOrdersWithQualityIssues: woDataQualityCount,
      note: "Counts reflect records with at least one flagged issue (missing status/value, non-core sector label, negative receivable, etc.) — see get_deals/get_work_orders dataQuality fields for specifics. Every rupee figure above has a pre-formatted '...Formatted' twin — always use that string verbatim in your answer rather than converting to Lakh/Crore yourself; you are unreliable at that arithmetic.",
    },
  };
}

// ---------- get_board_schema ----------

export function getBoardSchema() {
  return {
    dealsBoard: {
      itemNameField: "Deal Name",
      columns: DEALS_COLUMNS.map((c) => ({ field: c.title, type: c.kind })),
    },
    workOrdersBoard: {
      itemNameField: "Deal name masked (work order item name)",
      columns: WO_COLUMNS.map((c) => ({ field: c.title, type: c.kind })),
    },
  };
}

export async function loadAllData() {
  const [{ deals, fetchedAt: dealsFetchedAt }, { workOrders, fetchedAt: woFetchedAt }] = await Promise.all([
    getDeals(),
    getWorkOrders(),
  ]);
  return { deals, workOrders, dealsFetchedAt, woFetchedAt };
}
