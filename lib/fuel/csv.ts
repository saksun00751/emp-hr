/** CSV for Excel: UTF-8 BOM (so Thai renders), CRLF line endings. Pure. */
export type CsvCell = string | number | null | undefined;

/** A plain number written as text, e.g. "-5.00" — safe even with a leading minus. */
const NUMERIC = /^-?\d+(\.\d+)?$/;

/**
 * Text starting with = + - @ (or tab/CR) is run as a formula by Excel and
 * Sheets. Supplier names, document numbers and notes are user-typed, so
 * prefix them with an apostrophe. Real numbers are left untouched.
 */
function cell(value: CsvCell): string {
  if (value === null || value === undefined) return "";
  let text = String(value);
  if (typeof value === "string" && /^[=+\-@\t\r]/.test(text) && !NUMERIC.test(text)) {
    text = `'${text}`;
  }
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

export function toCsv(headers: readonly string[], rows: readonly CsvCell[][]): string {
  return "﻿" + [headers, ...rows].map((row) => row.map(cell).join(",")).join("\r\n") + "\r\n";
}
