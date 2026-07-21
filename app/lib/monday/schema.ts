/**
 * Board schema shared by the one-time seed script (creates boards/columns
 * on monday.com from the raw JSON export) and the runtime normalization
 * layer (interprets what comes back from the API).
 *
 * Deliberate choice: every categorical/status-like field is stored as a
 * plain `text` column on monday.com, not a native Status/Dropdown column.
 * The source data contains junk (duplicate header rows embedded as data,
 * typos like "BIlled", inconsistent casing) that a Status column's fixed
 * label set would silently reject or require pre-cleaning before import —
 * which would hide the real-world messiness from the system this
 * assignment is testing. Instead, raw values are preserved exactly as
 * extracted, and all canonicalization happens transparently in
 * lib/monday/normalize.ts, with data-quality issues surfaced to the user
 * rather than silently dropped.
 */

export type ColumnKind = "text" | "date" | "numbers";

export interface ColumnDef {
  /** Key in the extracted JSON row objects (data/deals.json, data/work_orders.json) */
  key: string;
  /** Column title as created on monday.com */
  title: string;
  kind: ColumnKind;
}

// First entry is always the item name (maps to monday's built-in "name" field).
export const DEALS_ITEM_NAME_KEY = "Deal Name";
export const DEALS_COLUMNS: ColumnDef[] = [
  { key: "Owner code", title: "Owner Code", kind: "text" },
  { key: "Client Code", title: "Client Code", kind: "text" },
  { key: "Deal Status", title: "Deal Status", kind: "text" },
  { key: "Close Date (A)", title: "Close Date", kind: "date" },
  { key: "Closure Probability", title: "Closure Probability", kind: "text" },
  { key: "Masked Deal value", title: "Deal Value (INR)", kind: "numbers" },
  { key: "Tentative Close Date", title: "Tentative Close Date", kind: "date" },
  { key: "Deal Stage", title: "Deal Stage", kind: "text" },
  { key: "Product deal", title: "Product Deal", kind: "text" },
  { key: "Sector/service", title: "Sector", kind: "text" },
  { key: "Created Date", title: "Created Date", kind: "date" },
];

export const WO_ITEM_NAME_KEY = "Deal name masked";
export const WO_COLUMNS: ColumnDef[] = [
  { key: "Customer Name Code", title: "Customer Code", kind: "text" },
  { key: "Serial #", title: "Serial No", kind: "text" },
  { key: "Nature of Work", title: "Nature of Work", kind: "text" },
  { key: "Last executed month of recurring project", title: "Last Executed Month (Recurring)", kind: "text" },
  { key: "Execution Status", title: "Execution Status", kind: "text" },
  { key: "Data Delivery Date", title: "Data Delivery Date", kind: "date" },
  { key: "Date of PO/LOI", title: "PO/LOI Date", kind: "date" },
  { key: "Document Type", title: "Document Type", kind: "text" },
  { key: "Probable Start Date", title: "Probable Start Date", kind: "date" },
  { key: "Probable End Date", title: "Probable End Date", kind: "date" },
  { key: "BD/KAM Personnel code", title: "Owner Code", kind: "text" },
  { key: "Sector", title: "Sector", kind: "text" },
  { key: "Type of Work", title: "Type of Work", kind: "text" },
  { key: "Is any Skylark software platform part of the client deliverables in this deal?", title: "Software Platform In Scope", kind: "text" },
  { key: "Last invoice date", title: "Last Invoice Date", kind: "date" },
  { key: "latest invoice no.", title: "Latest Invoice No", kind: "text" },
  { key: "Amount in Rupees (Excl of GST) (Masked)", title: "Amount Excl GST (INR)", kind: "numbers" },
  { key: "Amount in Rupees (Incl of GST) (Masked)", title: "Amount Incl GST (INR)", kind: "numbers" },
  { key: "Billed Value in Rupees (Excl of GST.) (Masked)", title: "Billed Value Excl GST (INR)", kind: "numbers" },
  { key: "Billed Value in Rupees (Incl of GST.) (Masked)", title: "Billed Value Incl GST (INR)", kind: "numbers" },
  { key: "Collected Amount in Rupees (Incl of GST.) (Masked)", title: "Collected Amount Incl GST (INR)", kind: "numbers" },
  { key: "Amount to be billed in Rs. (Exl. of GST) (Masked)", title: "Amount To Be Billed Excl GST (INR)", kind: "numbers" },
  { key: "Amount to be billed in Rs. (Incl. of GST) (Masked)", title: "Amount To Be Billed Incl GST (INR)", kind: "numbers" },
  { key: "Amount Receivable (Masked)", title: "Amount Receivable (INR)", kind: "numbers" },
  { key: "AR Priority account", title: "AR Priority", kind: "text" },
  { key: "Quantity by Ops", title: "Quantity By Ops", kind: "text" },
  { key: "Quantities as per PO", title: "Quantity As Per PO", kind: "text" },
  { key: "Quantity billed (till date)", title: "Quantity Billed To Date", kind: "text" },
  { key: "Balance in quantity", title: "Balance Quantity", kind: "text" },
  { key: "Invoice Status", title: "Invoice Status", kind: "text" },
  { key: "Expected Billing Month", title: "Expected Billing Month", kind: "text" },
  { key: "Actual Billing Month", title: "Actual Billing Month", kind: "text" },
  { key: "Actual Collection Month", title: "Actual Collection Month", kind: "text" },
  { key: "WO Status (billed)", title: "WO Status", kind: "text" },
  { key: "Collection status", title: "Collection Status", kind: "text" },
  { key: "Collection Date", title: "Collection Date", kind: "date" },
  { key: "Billing Status", title: "Billing Status", kind: "text" },
];
