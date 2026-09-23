/** CSV for Excel: UTF-8 BOM (so Thai renders), CRLF line endings. Pure. */
export type CsvCell = string | number | null | undefined;

function cell(value: CsvCell): string {
  if (value === null || value === undefined) return "";
  const text = String(value);
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

export function toCsv(headers: readonly string[], rows: readonly CsvCell[][]): string {
  return "﻿" + [headers, ...rows].map((row) => row.map(cell).join(",")).join("\r\n") + "\r\n";
}
