import { describe, expect, it } from "vitest";
import { parseThaiHolidays } from "@/lib/holiday-ics";

const event = (start: string, end: string, summary: string, description = "วันหยุดนักขัตฤกษ์") =>
  ["BEGIN:VEVENT", `DTSTART;VALUE=DATE:${start}`, `DTEND;VALUE=DATE:${end}`, `DESCRIPTION:${description}`, `SUMMARY:${summary}`, "END:VEVENT"].join("\r\n");

const calendar = (...events: string[]) => ["BEGIN:VCALENDAR", ...events, "END:VCALENDAR"].join("\r\n");

describe("Thai holiday calendar", () => {
  it("keeps public holidays of the year, oldest first, and drops observances", () => {
    const ics = calendar(
      event("20270413", "20270414", "วันสงกรานต์"),
      event("20270214", "20270215", "วันวาเลนไทน์", "วันสำคัญ\\nหากต้องการซ่อนวันสำคัญ"),
      event("20270101", "20270102", "วันขื้นปีใหม่"),
      event("20261231", "20270101", "วันสิ้นปี")
    );
    expect(parseThaiHolidays(ics, 2027)).toEqual([
      { date: "2027-01-01", name: "วันขึ้นปีใหม่" },
      { date: "2027-04-13", name: "วันสงกรานต์" },
    ]);
  });

  it("unfolds long lines, unescapes text and removes zero-width characters", () => {
    const ics = calendar(event("20271210", "20271211", "\u200Bวันรัฐ\r\n ธรรมนูญ\\, ชดเชย"));
    expect(parseThaiHolidays(ics, 2027)).toEqual([{ date: "2027-12-10", name: "วันรัฐธรรมนูญ, ชดเชย" }]);
  });

  it("expands a multi-day event and joins two holidays on one date", () => {
    const ics = calendar(event("20270413", "20270415", "วันสงกรานต์"), event("20270414", "20270415", "วันครอบครัว"));
    expect(parseThaiHolidays(ics, 2027)).toEqual([
      { date: "2027-04-13", name: "วันสงกรานต์" },
      { date: "2027-04-14", name: "วันสงกรานต์ / วันครอบครัว" },
    ]);
  });

  it("returns nothing for text that is not a calendar", () => {
    expect(parseThaiHolidays("<html>error</html>", 2027)).toEqual([]);
  });
});
