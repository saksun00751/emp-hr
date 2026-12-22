/** Reads Thai public holidays out of Google's holiday calendar (iCalendar). Pure. */

export interface ImportedHoliday {
  date: string;
  name: string;
}

/** The calendar also lists observances (Valentine's, Christmas …); only these are days off. */
const PUBLIC_HOLIDAY = "วันหยุดนักขัตฤกษ์";
const MAX_NAME_LENGTH = 100;

const unescape = (value: string) => value.replace(/\\([\\;,nN])/g, (_, c) => (c === "n" || c === "N" ? " " : c));

const cleanName = (value: string) =>
  unescape(value)
    .replace(/[\u200B-\u200D\uFEFF]/g, "")
    .replace("วันขื้นปีใหม่", "วันขึ้นปีใหม่") // misspelled at the source
    .replace(/\s+/g, " ")
    .trim();

const isoDate = (compact: string) => `${compact.slice(0, 4)}-${compact.slice(4, 6)}-${compact.slice(6, 8)}`;

/** The public holidays of `year`, one per date (events sharing a date are joined), oldest first. */
export function parseThaiHolidays(ics: string, year: number): ImportedHoliday[] {
  const byDate = new Map<string, string[]>();
  // Long lines are folded onto continuation lines that start with a space or tab.
  const events = ics.replace(/\r?\n[ \t]/g, "").split("BEGIN:VEVENT").slice(1);

  for (const event of events) {
    const field = (name: string) => new RegExp(`^${name}(?:;[^:\\r\\n]*)?:([^\\r\\n]*)`, "m").exec(event)?.[1] ?? "";
    const start = field("DTSTART");
    const name = cleanName(field("SUMMARY"));
    if (!/^\d{8}$/.test(start) || !name || !field("DESCRIPTION").startsWith(PUBLIC_HOLIDAY)) continue;

    // DTEND is the day after the last one.
    const end = /^\d{8}$/.test(field("DTEND")) ? isoDate(field("DTEND")) : "";
    const day = new Date(`${isoDate(start)}T00:00:00Z`);
    let date = isoDate(start);
    do {
      if (date.startsWith(`${year}-`)) {
        const names = byDate.get(date) ?? [];
        if (!names.includes(name)) byDate.set(date, [...names, name]);
      }
      day.setUTCDate(day.getUTCDate() + 1);
      date = day.toISOString().slice(0, 10);
    } while (date < end);
  }

  return [...byDate]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([date, names]) => ({ date, name: names.join(" / ").slice(0, MAX_NAME_LENGTH) }));
}
