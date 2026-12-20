// pdf-parse and exceljs load on first import, not at boot: plan import is rare
// and pdfjs alone is several MB of code.

/** What goes to the model: a document's text, or pictures of it. */
export type ExtractedDocument =
  | { kind: "text"; text: string }
  | { kind: "images"; images: { contentType: string; base64: string }[] };

/** A PDF with less text than this is a scan, so its pages go as pictures. */
const SCAN_TEXT_THRESHOLD = 200;
/** Never more pages than this as pictures. */
const MAX_PDF_IMAGE_PAGES = 5;
/** Pages read for text; a plan longer than this is not a plan. */
const MAX_PDF_TEXT_PAGES = 30;
/** About 150 dpi across an A4 page: small print in a table stays readable. */
const PAGE_IMAGE_WIDTH = 1240;
const MAX_TEXT_CHARS = 40_000;
const MAX_SHEETS = 5;
const MAX_ROWS = 400;
const MAX_COLUMNS = 30;

const IMAGE_TYPES = new Set(["image/jpeg", "image/png", "image/webp"]);
const XLSX = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

/** pdf-parse marks each page's end with "-- 1 of 3 --". */
const PAGE_MARKER = /^-- \d+ of \d+ --$/gm;

/** One row per line, cells joined by " | ", empty rows and trailing empty cells dropped. */
export function gridToText(rows: string[][]): string {
  return rows
    .map((row) => {
      const cells = row.slice(0, MAX_COLUMNS).map((cell) => cell.replace(/\s+/g, " ").trim());
      while (cells.length > 0 && cells[cells.length - 1] === "") cells.pop();
      return cells.join(" | ");
    })
    .filter((line) => line.replace(/[|\s]/g, "") !== "")
    .join("\n");
}

/** The delimiter the first line uses most: comma, semicolon (Excel in some locales) or tab. */
function delimiterOf(text: string): string {
  const firstLine = text.slice(0, text.search(/\r?\n|$/));
  const counts = [",", ";", "\t"].map((delimiter) => ({ delimiter, count: firstLine.split(delimiter).length }));
  return counts.reduce((best, next) => (next.count > best.count ? next : best)).delimiter;
}

/** RFC 4180 CSV: quoted cells, doubled quotes, CRLF or LF. */
export function parseCsv(input: string): string[][] {
  const text = input.replace(/^﻿/, "");
  const delimiter = delimiterOf(text);
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  for (let index = 0; index < text.length; index += 1) {
    const char = text[index];
    if (quoted) {
      if (char === '"' && text[index + 1] === '"') {
        cell += '"';
        index += 1;
      } else if (char === '"') {
        quoted = false;
      } else {
        cell += char;
      }
    } else if (char === '"' && cell === "") {
      quoted = true;
    } else if (char === delimiter) {
      row.push(cell);
      cell = "";
    } else if (char === "\n" || char === "\r") {
      if (char === "\r" && text[index + 1] === "\n") index += 1;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = "";
      if (rows.length >= MAX_ROWS) return rows;
    } else {
      cell += char;
    }
  }
  if (cell !== "" || row.length > 0) {
    row.push(cell);
    rows.push(row);
  }
  return rows;
}

async function xlsxToText(bytes: Buffer): Promise<string> {
  const { default: ExcelJS } = await import("exceljs");
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(Uint8Array.from(bytes).buffer);
  return workbook.worksheets
    .slice(0, MAX_SHEETS)
    .map((sheet) => {
      const rows: string[][] = [];
      sheet.eachRow({ includeEmpty: false }, (row) => {
        if (rows.length >= MAX_ROWS) return;
        const cells: string[] = [];
        for (let column = 1; column <= Math.min(row.cellCount, MAX_COLUMNS); column += 1) {
          cells.push(row.getCell(column).text ?? "");
        }
        rows.push(cells);
      });
      const grid = gridToText(rows);
      return grid ? `Sheet: ${sheet.name}\n${grid}` : "";
    })
    .filter(Boolean)
    .join("\n\n");
}

async function pdfContent(bytes: Buffer): Promise<ExtractedDocument> {
  const { PDFParse } = await import("pdf-parse");
  const parser = new PDFParse({ data: new Uint8Array(bytes) });
  try {
    const result = await parser.getText({ first: MAX_PDF_TEXT_PAGES });
    const text = result.text.replace(PAGE_MARKER, "").trim();
    if (text.replace(/\s+/g, " ").length >= SCAN_TEXT_THRESHOLD) {
      return { kind: "text", text: text.slice(0, MAX_TEXT_CHARS) };
    }
    const shots = await parser.getScreenshot({
      first: MAX_PDF_IMAGE_PAGES,
      desiredWidth: PAGE_IMAGE_WIDTH,
      imageBuffer: true,
      imageDataUrl: false,
    });
    return {
      kind: "images",
      images: shots.pages
        .slice(0, MAX_PDF_IMAGE_PAGES)
        .map((page) => ({ contentType: "image/png", base64: Buffer.from(page.data).toString("base64") })),
    };
  } finally {
    await parser.destroy();
  }
}

/**
 * A file as something the model can read, before any model call: text from a
 * spreadsheet or a PDF's text layer, pictures of a scanned PDF, or the image
 * itself. Throws UNSUPPORTED_FILE for any other type, or a file that won't parse.
 */
export async function extractDocument(contentType: string, bytes: Buffer): Promise<ExtractedDocument> {
  try {
    if (IMAGE_TYPES.has(contentType)) {
      return { kind: "images", images: [{ contentType, base64: bytes.toString("base64") }] };
    }
    if (contentType === "text/csv") {
      return { kind: "text", text: gridToText(parseCsv(bytes.toString("utf8"))).slice(0, MAX_TEXT_CHARS) };
    }
    if (contentType === XLSX) return { kind: "text", text: (await xlsxToText(bytes)).slice(0, MAX_TEXT_CHARS) };
    if (contentType === "application/pdf") return await pdfContent(bytes);
  } catch {
    throw new Error("UNSUPPORTED_FILE");
  }
  throw new Error("UNSUPPORTED_FILE");
}
