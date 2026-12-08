/**
 * Client-side PDF export for reports. jsPDF and its table plugin are loaded only
 * when someone exports, so they stay out of the page bundle.
 *
 * The built-in PDF fonts cannot draw symbols such as ₵, so figures are plain
 * numbers and the currency code goes in the column headers.
 */

export type PdfCell = string | { text: string; bold?: boolean; muted?: boolean };

export type PdfRow =
  | { kind: "section"; label: string }
  | { kind: "row"; cells: PdfCell[] }
  | { kind: "subtotal"; cells: PdfCell[] };

export interface PdfReport {
  filename: string;
  title: string;
  company: string;
  /** e.g. "As of 8 December 2026" or a date range. */
  period: string;
  /** Short summary pairs printed above the table, e.g. ["Total debits", "317,635.00"]. */
  summary?: [string, string][];
  columns: { header: string; numeric?: boolean; width?: number }[];
  rows: PdfRow[];
  foot?: PdfCell[];
  note?: string;
}

const INK: [number, number, number] = [16, 17, 20];
const MUTED: [number, number, number] = [91, 96, 107];
const FAINT: [number, number, number] = [139, 144, 154];
const LINE: [number, number, number] = [232, 234, 238];
const TINT: [number, number, number] = [244, 245, 247];
const VIOLET: [number, number, number] = [110, 71, 255];

/** Plain grouped number with two decimals, safe for the standard PDF fonts. */
export function pdfAmount(value: number): string {
  const formatted = new Intl.NumberFormat("en-GB", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(
    Math.abs(value),
  );
  return value < 0 ? `(${formatted})` : formatted;
}

export async function exportReportPdf(report: PdfReport): Promise<void> {
  const [{ jsPDF }, { autoTable }] = await Promise.all([import("jspdf"), import("jspdf-autotable")]);
  const wide = report.columns.length > 5;
  const doc = new jsPDF({ orientation: wide ? "landscape" : "portrait", unit: "pt", format: "a4" });
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const margin = 40;

  // Header block
  doc.setFillColor(...VIOLET);
  doc.roundedRect(margin, margin, 18, 18, 4, 4, "F");
  doc.setFont("helvetica", "bold");
  doc.setFontSize(11);
  doc.setTextColor(255, 255, 255);
  doc.text("L", margin + 9, margin + 13, { align: "center" });
  doc.setTextColor(...INK);
  doc.setFontSize(10);
  doc.text(report.company, margin + 26, margin + 13);

  doc.setFontSize(20);
  doc.text(report.title, margin, margin + 52);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(10);
  doc.setTextColor(...MUTED);
  doc.text(report.period, margin, margin + 70);

  let y = margin + 88;
  if (report.summary?.length) {
    const gap = 8;
    const boxWidth = (pageWidth - margin * 2 - gap * (report.summary.length - 1)) / report.summary.length;
    report.summary.forEach(([label, value], index) => {
      const x = margin + index * (boxWidth + gap);
      doc.setDrawColor(...LINE);
      doc.setFillColor(...TINT);
      doc.roundedRect(x, y, boxWidth, 46, 6, 6, "FD");
      doc.setFontSize(7.5);
      doc.setTextColor(...MUTED);
      doc.text(label.toUpperCase(), x + 10, y + 16, { charSpace: 0.6 });
      doc.setFont("courier", "bold");
      doc.setFontSize(12);
      doc.setTextColor(...INK);
      doc.text(value, x + 10, y + 35, { maxWidth: boxWidth - 20 });
      doc.setFont("helvetica", "normal");
    });
    y += 62;
  }

  const numericCols = new Set(report.columns.flatMap((column, index) => (column.numeric ? [index] : [])));
  const span = report.columns.length;

  const toCell = (cell: PdfCell, index: number, extra: Record<string, unknown> = {}) => {
    const value = typeof cell === "string" ? { text: cell } : cell;
    return {
      content: value.text,
      styles: {
        halign: numericCols.has(index) ? "right" : "left",
        fontStyle: value.bold ? "bold" : "normal",
        textColor: value.muted ? FAINT : INK,
        ...extra,
      },
    };
  };

  const body = report.rows.map((row) => {
    if (row.kind === "section") {
      return [
        {
          content: row.label.toUpperCase(),
          colSpan: span,
          styles: { fillColor: TINT, textColor: MUTED, fontStyle: "bold", fontSize: 7.5, cellPadding: { top: 6, bottom: 4, left: 8, right: 8 } },
        },
      ];
    }
    if (row.kind === "subtotal") {
      return row.cells.map((cell, index) => toCell(cell, index, { fontStyle: "bold", textColor: MUTED, fontSize: 8 }));
    }
    return row.cells.map((cell, index) => toCell(cell, index));
  });

  autoTable(doc, {
    startY: y,
    margin: { left: margin, right: margin, bottom: 48 },
    head: [report.columns.map((column) => ({ content: column.header, styles: { halign: column.numeric ? "right" : "left" } }))],
    body: body as never,
    foot: report.foot ? [report.foot.map((cell, index) => toCell(cell, index, { fontStyle: "bold" }))] as never : undefined,
    showFoot: "lastPage",
    theme: "plain",
    styles: { font: "helvetica", fontSize: 8.5, textColor: INK, cellPadding: { top: 5, bottom: 5, left: 8, right: 8 }, lineColor: LINE },
    headStyles: { fillColor: INK, textColor: [255, 255, 255], fontStyle: "bold", fontSize: 8 },
    footStyles: { fillColor: TINT, textColor: INK, lineWidth: { top: 1 }, lineColor: INK },
    bodyStyles: { lineWidth: { bottom: 0.5 } },
    columnStyles: Object.fromEntries(
      report.columns.flatMap((column, index) => (column.width ? [[index, { cellWidth: column.width }]] : [])),
    ),
    didParseCell: (data) => {
      // Codes and figures in a fixed-width face so columns line up.
      const fullRow = Array.isArray(data.row.raw) && data.row.raw.length > 1;
      if (data.section === "body" && fullRow && (numericCols.has(data.column.index) || data.column.index === 0)) {
        data.cell.styles.font = "courier";
      }
      if (data.section === "foot" && numericCols.has(data.column.index)) {
        data.cell.styles.font = "courier";
      }
    },
  });

  // Footer on every page: note, generated time, page x of y.
  const pages = doc.getNumberOfPages();
  const stamp = new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeStyle: "short" }).format(new Date());
  for (let page = 1; page <= pages; page += 1) {
    doc.setPage(page);
    doc.setDrawColor(...LINE);
    doc.line(margin, pageHeight - 32, pageWidth - margin, pageHeight - 32);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(7.5);
    doc.setTextColor(...FAINT);
    doc.text(`${report.note ? `${report.note} · ` : ""}Generated ${stamp} · LedgerFlow`, margin, pageHeight - 20);
    doc.text(`Page ${page} of ${pages}`, pageWidth - margin, pageHeight - 20, { align: "right" });
  }

  doc.save(report.filename);
}
