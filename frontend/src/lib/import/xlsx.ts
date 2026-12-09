/**
 * Reads the sheets of an Excel workbook (.xlsx) in the browser, with no library: the file is a
 * zip of XML parts, unzipped with the browser's own DecompressionStream. Cells come back as
 * text, as a CSV would give them: shared and inline strings, the saved result of formulas,
 * numbers as written, and cells formatted as dates as ISO dates (YYYY-MM-DD).
 */
import { clean } from "./statement";

export interface Sheet {
  name: string;
  rows: string[][];
}

/** The old binary .xls format is not a zip; callers say so instead of failing quietly. */
export class WorkbookError extends Error {}

// ─── Zip ────────────────────────────────────────────────────────────

interface ZipEntry {
  method: number;
  compressedSize: number;
  localOffset: number;
}

function zipEntries(bytes: Uint8Array): Map<string, ZipEntry> {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  // The end-of-central-directory record sits in the last 64 KiB (after an optional comment).
  let end = -1;
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 65_557); i -= 1) {
    if (view.getUint32(i, true) === 0x06054b50) {
      end = i;
      break;
    }
  }
  if (end < 0) throw new WorkbookError("not a zip");
  const count = view.getUint16(end + 10, true);
  let at = view.getUint32(end + 16, true);
  const entries = new Map<string, ZipEntry>();
  const names = new TextDecoder();
  for (let n = 0; n < count; n += 1) {
    if (view.getUint32(at, true) !== 0x02014b50) throw new WorkbookError("broken zip directory");
    const nameLength = view.getUint16(at + 28, true);
    const extraLength = view.getUint16(at + 30, true);
    const commentLength = view.getUint16(at + 32, true);
    const name = names.decode(bytes.subarray(at + 46, at + 46 + nameLength));
    entries.set(name, {
      method: view.getUint16(at + 10, true),
      compressedSize: view.getUint32(at + 20, true),
      localOffset: view.getUint32(at + 42, true),
    });
    at += 46 + nameLength + extraLength + commentLength;
  }
  return entries;
}

async function unzip(bytes: Uint8Array, entry: ZipEntry): Promise<string> {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const start = entry.localOffset + 30 + view.getUint16(entry.localOffset + 26, true) + view.getUint16(entry.localOffset + 28, true);
  const data = bytes.slice(start, start + entry.compressedSize);
  if (entry.method === 0) return new TextDecoder().decode(data);
  if (entry.method !== 8) throw new WorkbookError(`unsupported compression ${entry.method}`);
  const stream = new Blob([data]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
  return new Response(stream).text();
}

// ─── Workbook parts ─────────────────────────────────────────────────

const xml = (text: string) => new DOMParser().parseFromString(text, "application/xml");
/** Elements by local name, whatever namespace prefix the writer used. */
const all = (node: Document | Element, name: string) => Array.from(node.getElementsByTagNameNS("*", name));
const first = (node: Document | Element, name: string) => node.getElementsByTagNameNS("*", name)[0] ?? null;

/** Built-in number formats that show a date. */
const DATE_FORMATS = new Set([14, 15, 16, 17, 18, 19, 20, 21, 22, 27, 30, 36, 45, 46, 47, 50, 57]);

/** Whether a custom number format shows a date: d, m or y outside quotes, brackets and escapes. */
function isDateFormat(code: string): boolean {
  const bare = code.replace(/"[^"]*"|\[[^\]]*\]|\\./g, "");
  return /[dy]/i.test(bare) || /m/i.test(bare.replace(/[hs]:?m+|m+:?s/gi, ""));
}

/** For each cell style (the `s` attribute), whether it shows a date. */
function dateStyles(stylesXml: string | null): boolean[] {
  if (!stylesXml) return [];
  const doc = xml(stylesXml);
  const custom = new Map<number, string>();
  for (const f of all(doc, "numFmt")) custom.set(Number(f.getAttribute("numFmtId")), f.getAttribute("formatCode") ?? "");
  const cellXfs = first(doc, "cellXfs");
  if (!cellXfs) return [];
  return all(cellXfs, "xf").map((xf) => {
    const id = Number(xf.getAttribute("numFmtId") ?? 0);
    return DATE_FORMATS.has(id) || (custom.has(id) && isDateFormat(custom.get(id)!));
  });
}

/** Text of a string item, rich-text runs joined, phonetic hints left out. */
function itemText(item: Element): string {
  return all(item, "t")
    .filter((t) => (t.parentNode as Element | null)?.localName !== "rPh")
    .map((t) => t.textContent ?? "")
    .join("");
}

/** An Excel date serial as YYYY-MM-DD (1900 system, or the 1904 one some Mac files use). */
function serialToIso(serial: number, from1904: boolean): string | null {
  if (!Number.isFinite(serial) || serial < 1) return null;
  const days = Math.floor(serial) + (from1904 ? 1462 : 0);
  // Excel counts 29 Feb 1900, which never existed; serials from 61 on are one day ahead.
  const ms = Date.UTC(1899, 11, 31) + (days >= 61 ? days - 1 : days) * 86_400_000;
  return new Date(ms).toISOString().slice(0, 10);
}

/** Column index from a reference such as "C5" (C → 2). */
function columnOf(ref: string): number {
  let n = 0;
  for (const c of ref) {
    const code = c.charCodeAt(0);
    if (code < 65 || code > 90) break;
    n = n * 26 + (code - 64);
  }
  return n - 1;
}

function readSheet(sheetXml: string, shared: string[], dates: boolean[], from1904: boolean): string[][] {
  const doc = xml(sheetXml);
  const rows: string[][] = [];
  for (const row of all(doc, "row")) {
    const index = Number(row.getAttribute("r") ?? rows.length + 1) - 1;
    const cells: string[] = [];
    let next = 0;
    for (const cell of all(row, "c")) {
      const ref = cell.getAttribute("r");
      const col = ref ? columnOf(ref) : next;
      next = col + 1;
      const type = cell.getAttribute("t");
      const raw = first(cell, "v")?.textContent ?? "";
      let value: string;
      if (type === "s") value = shared[Number(raw)] ?? "";
      else if (type === "inlineStr") value = first(cell, "is") ? itemText(first(cell, "is")!) : "";
      else if (type === "b") value = raw === "1" ? "TRUE" : raw === "0" ? "FALSE" : "";
      else if (type === "e") value = "";
      else if (type === "str" || type === "d") value = raw;
      else if (raw && dates[Number(cell.getAttribute("s") ?? 0)]) value = serialToIso(Number(raw), from1904) ?? raw;
      else value = raw;
      cells[col] = clean(value);
    }
    rows[index] = Array.from(cells, (c) => c ?? "");
  }
  // Rows Excel skipped (never written) are blank.
  return Array.from(rows, (r) => r ?? []);
}

/** Every sheet of the workbook that has anything in it, in the workbook's order. */
export async function readWorkbook(buffer: ArrayBuffer): Promise<Sheet[]> {
  const bytes = new Uint8Array(buffer);
  if (bytes[0] !== 0x50 || bytes[1] !== 0x4b) throw new WorkbookError("not a zip");
  const entries = zipEntries(bytes);
  const part = async (name: string) => {
    const entry = entries.get(name);
    return entry ? unzip(bytes, entry) : null;
  };
  const workbookXml = await part("xl/workbook.xml");
  if (!workbookXml) throw new WorkbookError("no workbook part");
  const workbook = xml(workbookXml);
  const from1904 = ["1", "true"].includes(first(workbook, "workbookPr")?.getAttribute("date1904") ?? "");

  const rels = new Map<string, string>();
  const relsXml = await part("xl/_rels/workbook.xml.rels");
  if (relsXml) {
    for (const r of all(xml(relsXml), "Relationship")) rels.set(r.getAttribute("Id") ?? "", r.getAttribute("Target") ?? "");
  }
  const sharedXml = await part("xl/sharedStrings.xml");
  const shared = sharedXml ? all(xml(sharedXml), "si").map(itemText) : [];
  const dates = dateStyles(await part("xl/styles.xml"));

  const sheets: Sheet[] = [];
  for (const [index, sheet] of all(workbook, "sheet").entries()) {
    const id = sheet.getAttributeNS("http://schemas.openxmlformats.org/officeDocument/2006/relationships", "id") ?? sheet.getAttribute("r:id") ?? "";
    let target = rels.get(id) ?? `worksheets/sheet${index + 1}.xml`;
    target = target.startsWith("/") ? target.slice(1) : `xl/${target}`;
    const sheetXml = await part(target);
    if (!sheetXml) continue;
    const rows = readSheet(sheetXml, shared, dates, from1904);
    if (rows.some((r) => r.some(Boolean))) sheets.push({ name: sheet.getAttribute("name") ?? `Sheet ${index + 1}`, rows });
  }
  return sheets;
}
