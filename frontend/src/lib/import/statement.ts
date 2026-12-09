/**
 * Reading a bank, MoMo or cash statement that people keep in Excel: CSV or tab-separated
 * text (a paste from Excel), title rows above the header, multi-line cells, amounts with
 * thousands separators and currency signs, dates such as 30-Nov-26, and a running balance.
 *
 * Money is handled in pesewas as BigInt, never as floating point.
 */

export type ColumnRole =
  | "ignore"
  | "date"
  | "description"
  | "counterparty"
  | "account"
  | "project"
  | "reference"
  | "out"
  | "in"
  | "amount"
  | "balance";

export const ROLE_LABELS: Record<ColumnRole, string> = {
  ignore: "Don't import",
  date: "Date",
  description: "Description",
  counterparty: "Paid to / received from",
  account: "Account (bank, MoMo, cash)",
  project: "Project",
  reference: "Reference",
  out: "Money out",
  in: "Money in",
  amount: "Amount (+ in, − out)",
  balance: "Running balance (to check)",
};

export type DateOrder = "dmy" | "mdy";

// ─── Text ───────────────────────────────────────────────────────────

/** UTF-8 when it is valid, otherwise Windows-1252 (what Excel on Windows writes). */
export function decodeBytes(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let text: string;
  try {
    text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    text = new TextDecoder("windows-1252").decode(bytes);
  }
  return text.replace(/^﻿/, "");
}

/** Tabs win when present (a paste from Excel); otherwise commas or semicolons, whichever is commoner. */
export function detectDelimiter(text: string): "," | "\t" | ";" {
  const sample = text.slice(0, 20_000);
  if (sample.includes("\t")) return "\t";
  const count = (ch: string) => {
    let n = 0;
    let quoted = false;
    for (const c of sample) {
      if (c === '"') quoted = !quoted;
      else if (c === ch && !quoted) n += 1;
    }
    return n;
  };
  return count(";") > count(",") ? ";" : ",";
}

/** RFC 4180 records: quoted cells may hold delimiters, quotes ("") and line breaks. */
export function parseDelimited(text: string, delimiter = detectDelimiter(text)): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < text.length; i += 1) {
    const c = text[i];
    if (quoted) {
      if (c === '"') {
        if (text[i + 1] === '"') {
          cell += '"';
          i += 1;
        } else quoted = false;
      } else cell += c;
    } else if (c === '"' && cell.trim() === "") {
      quoted = true;
      cell = "";
    } else if (c === delimiter) {
      row.push(cell);
      cell = "";
    } else if (c === "\n" || c === "\r") {
      if (c === "\r" && text[i + 1] === "\n") i += 1;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = "";
    } else cell += c;
  }
  if (cell !== "" || row.length > 0) {
    row.push(cell);
    rows.push(row);
  }
  return rows.map((r) => r.map(clean));
}

/** One line, single spaces: cells copied from Excel carry line breaks and non-breaking spaces. */
export function clean(value: string): string {
  return value.replace(/[\s ]+/g, " ").trim();
}

// ─── Header and columns ─────────────────────────────────────────────

const HEADER_WORDS =
  /\b(date|desc|description|narration|details|particulars|amount|sent|received|paid|debit|credit|withdrawals?|deposits?|balance|project|reference|ref|payee)\b/i;

/** The row that names the columns: the first among the top 30 with at least two header words. */
export function detectHeaderRow(rows: string[][]): number | null {
  let best: number | null = null;
  let bestScore = 1;
  rows.slice(0, 30).forEach((row, index) => {
    const score = row.filter((cell) => cell && cell.length < 40 && HEADER_WORDS.test(cell)).length;
    if (score > bestScore) {
      best = index;
      bestScore = score;
    }
  });
  return best;
}

const ROLE_RULES: [ColumnRole, RegExp][] = [
  ["balance", /balance/i],
  ["date", /date/i],
  ["account", /^(bank|account|wallet|till|source|paid from|paid via|via|mode|method|channel)( name| used)?$|^(bank|cash|momo) ?account$/i],
  ["counterparty", /received by|paid to|payee|beneficiary|counterparty|party|vendor|supplier|customer|\bname\b/i],
  ["project", /project|analytic|\bjob\b|\bsite\b|cost cent/i],
  ["reference", /\bref|cheque|voucher|receipt no/i],
  ["out", /sent|\bpaid\b|debit|withdraw|money out|payments?\b|expense|\bdr\b/i],
  ["in", /received|deposit|credit|money in|receipts?\b|\bcr\b/i],
  ["amount", /amount|value/i],
  ["description", /desc|narration|details|particular|memo|remark|purpose|item/i],
];

/** A role per column from its header; each role is used once. */
export function guessRoles(headers: string[]): ColumnRole[] {
  const used = new Set<ColumnRole>();
  return headers.map((header) => {
    if (!header) return "ignore";
    for (const [role, pattern] of ROLE_RULES) {
      if (!used.has(role) && pattern.test(header)) {
        used.add(role);
        return role;
      }
    }
    return "ignore";
  });
}

// ─── Values ─────────────────────────────────────────────────────────

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];

function iso(year: number, month: number, day: number): string | null {
  if (month < 1 || month > 12 || day < 1) return null;
  const last = new Date(Date.UTC(year, month, 0)).getUTCDate();
  if (day > last) return null;
  return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

const fullYear = (y: string) => (y.length === 2 ? 2000 + Number(y) : Number(y));
const monthOf = (word: string) => MONTHS.indexOf(word.slice(0, 3).toLowerCase()) + 1;

/** 30-Nov-26, 1 Dec 2026, Nov 30, 2026, 30/11/2026, 2026-11-30 or an Excel serial number. */
export function parseDate(raw: string, order: DateOrder = "dmy"): string | null {
  const value = raw.trim();
  if (!value) return null;
  let m = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(value);
  if (m) return iso(Number(m[1]), Number(m[2]), Number(m[3]));
  m = /^(\d{1,2})[\s\-/.]+([a-z]{3,9})\.?[\s\-/.,]+(\d{2}|\d{4})$/i.exec(value);
  if (m && monthOf(m[2])) return iso(fullYear(m[3]), monthOf(m[2]), Number(m[1]));
  m = /^([a-z]{3,9})\.?\s+(\d{1,2}),?\s+(\d{2}|\d{4})$/i.exec(value);
  if (m && monthOf(m[1])) return iso(fullYear(m[3]), monthOf(m[1]), Number(m[2]));
  m = /^(\d{1,2})[/.\-](\d{1,2})[/.\-](\d{2}|\d{4})$/.exec(value);
  if (m) {
    const [a, b] = [Number(m[1]), Number(m[2])];
    return order === "dmy" ? iso(fullYear(m[3]), b, a) : iso(fullYear(m[3]), a, b);
  }
  m = /^(\d{5})(\.\d+)?$/.exec(value);
  if (m && Number(m[1]) > 20000 && Number(m[1]) < 80000) {
    // Excel counts days from 30 Dec 1899.
    const date = new Date(Date.UTC(1899, 11, 30) + Number(m[1]) * 86_400_000);
    return iso(date.getUTCFullYear(), date.getUTCMonth() + 1, date.getUTCDate());
  }
  return null;
}

/** Day-first unless some date only makes sense month-first (a second part above 12). */
export function guessDateOrder(values: string[]): DateOrder {
  for (const value of values) {
    const m = /^(\d{1,2})[/.\-](\d{1,2})[/.\-]\d{2,4}$/.exec(value.trim());
    if (m && Number(m[2]) > 12 && Number(m[1]) <= 12) return "mdy";
  }
  return "dmy";
}

/**
 * Pesewas, or null for an empty cell. "GH¢ 1,234.5", "(250.00)" and "-250" all read;
 * `undefined` means the cell holds something that is not an amount.
 */
export function parseAmount(raw: string): bigint | null | undefined {
  let value = raw.replace(/GH[S¢₵]|GHC|¢|₵|\$|[\s ,]/gi, "");
  if (value === "" || value === "-" || value === "–") return null;
  let negative = false;
  if (/^\(.*\)$/.test(value)) {
    negative = true;
    value = value.slice(1, -1);
  }
  if (/^[-–]/.test(value)) {
    negative = !negative;
    value = value.slice(1);
  } else if (/-$/.test(value)) {
    negative = !negative;
    value = value.slice(0, -1);
  }
  const m = /^(\d+)(?:\.(\d*))?$/.exec(value);
  if (!m) return undefined;
  const decimals = (m[2] ?? "").padEnd(3, "0");
  let cents = BigInt(m[1]) * BigInt(100) + BigInt(decimals.slice(0, 2));
  if (Number(decimals[2]) >= 5) cents += BigInt(1); // half up
  return negative ? -cents : cents;
}

/** BigInt(1234567) → "12345.67" */
export function centsToString(cents: bigint): string {
  const negative = cents < BigInt(0);
  const abs = negative ? -cents : cents;
  return `${negative ? "-" : ""}${abs / BigInt(100)}.${String(abs % BigInt(100)).padStart(2, "0")}`;
}

// ─── Rows ───────────────────────────────────────────────────────────

export interface StatementRow {
  /** Position in the file, counting from 1. */
  line: number;
  date: string | null;
  rawDate: string;
  description: string;
  counterparty: string;
  /** The account the row belongs to, as written in the file (empty without an account column). */
  account: string;
  project: string;
  reference: string;
  direction: "IN" | "OUT";
  cents: bigint;
  balance: bigint | null;
  /** "opening": a balance line, not a transaction. */
  kind: "transaction" | "opening";
  /** Problems found in the file itself (a date or amount that does not read). */
  problems: string[];
  /** The running balance in the file disagrees with the movements above it. */
  balanceMismatch: { file: bigint; expected: bigint } | null;
}

export interface StatementSummary {
  opening: bigint | null;
  closing: bigint | null;
  mismatches: number;
  hasBalance: boolean;
}

const OPENING = /opening balance|balance b\/?f|brought forward|bal(ance)? bf/i;

/** Turns the data rows under the header into statement rows, then checks the running balance. */
export function readStatement(
  rows: string[][],
  headerRow: number | null,
  roles: ColumnRole[],
  order: DateOrder,
): { rows: StatementRow[]; summary: StatementSummary } {
  const col = (role: ColumnRole) => roles.indexOf(role);
  const at = (cells: string[], role: ColumnRole) => (col(role) >= 0 ? (cells[col(role)] ?? "") : "");
  const out: StatementRow[] = [];

  rows.forEach((cells, index) => {
    if (headerRow !== null && index <= headerRow) return;
    if (cells.every((cell) => !cell)) return;
    const rawDate = at(cells, "date");
    const date = parseDate(rawDate, order);
    const description = at(cells, "description");
    const moneyOut = parseAmount(at(cells, "out"));
    const moneyIn = parseAmount(at(cells, "in"));
    const signed = parseAmount(at(cells, "amount"));
    const balance = parseAmount(at(cells, "balance"));
    const amounts = [moneyOut, moneyIn, signed].filter((v): v is bigint => typeof v === "bigint" && v !== BigInt(0));
    // Units rows ("GH¢"), totals without a date and blank lines are not transactions.
    if (!date && amounts.length === 0 && !OPENING.test(description)) return;

    const problems: string[] = [];
    if (!date) problems.push(rawDate ? `“${rawDate}” is not a date LedgerFlow can read` : "No date");
    for (const [role, value] of [["out", moneyOut], ["in", moneyIn], ["amount", signed]] as const) {
      if (value === undefined) problems.push(`“${at(cells, role)}” is not an amount`);
    }

    let direction: "IN" | "OUT" = "OUT";
    let cents = BigInt(0);
    if (typeof signed === "bigint" && signed !== BigInt(0)) {
      direction = signed > BigInt(0) ? "IN" : "OUT";
      cents = signed > BigInt(0) ? signed : -signed;
    } else {
      const o = typeof moneyOut === "bigint" ? (moneyOut < BigInt(0) ? -moneyOut : moneyOut) : BigInt(0);
      const i = typeof moneyIn === "bigint" ? (moneyIn < BigInt(0) ? -moneyIn : moneyIn) : BigInt(0);
      if (o > BigInt(0) && i > BigInt(0)) problems.push("Both money in and money out are filled in");
      direction = i > BigInt(0) && o === BigInt(0) ? "IN" : "OUT";
      cents = direction === "IN" ? i : o;
    }

    const kind = OPENING.test(description) ? "opening" : "transaction";
    if (kind === "transaction" && cents === BigInt(0) && !problems.length) problems.push("No amount");
    out.push({
      line: index + 1,
      date,
      rawDate,
      description,
      counterparty: at(cells, "counterparty"),
      account: at(cells, "account"),
      project: at(cells, "project"),
      reference: at(cells, "reference"),
      direction,
      cents,
      balance: typeof balance === "bigint" ? balance : null,
      kind,
      problems,
      balanceMismatch: null,
    });
  });

  // Running balance, kept per account when the file holds several: start from the opening
  // line (or work back from the first balance shown).
  const running = new Map<string, bigint>();
  const openings = new Map<string, bigint>();
  let mismatches = 0;
  for (const row of out) {
    const key = row.account.trim().toLowerCase();
    const movement = row.direction === "IN" ? row.cents : -row.cents;
    if (row.kind === "opening") {
      const start = row.balance ?? running.get(key);
      if (start !== undefined) {
        running.set(key, start);
        if (!openings.has(key)) openings.set(key, start);
      }
      continue;
    }
    let current = running.get(key);
    if (current === undefined) {
      if (row.balance === null) continue;
      current = row.balance - movement;
      if (!openings.has(key)) openings.set(key, current);
    }
    current += movement;
    if (row.balance !== null && row.balance !== current) {
      row.balanceMismatch = { file: row.balance, expected: current };
      mismatches += 1;
      current = row.balance;
    }
    running.set(key, current);
  }
  // Opening and closing figures only mean something for a file of one account.
  const single = running.size <= 1 && openings.size <= 1;
  const opening = single ? ([...openings.values()][0] ?? null) : null;
  const closing = single ? ([...running.values()][0] ?? null) : null;
  return {
    rows: out,
    summary: { opening, closing, mismatches, hasBalance: col("balance") >= 0 },
  };
}
