import { describe, expect, it } from "vitest";
import { toCsv } from "@/lib/fuel/csv";

const BOM = "﻿";

describe("toCsv", () => {
  it("prefixes a BOM, uses CRLF and ends with a newline", () => {
    expect(toCsv(["a", "b"], [[1, "x"]])).toBe(`${BOM}a,b\r\n1,x\r\n`);
  });

  it("quotes cells containing commas, quotes or newlines", () => {
    expect(toCsv(["v"], [["a,b"], ['say "hi"'], ["line\nbreak"]])).toBe(
      `${BOM}v\r\n"a,b"\r\n"say ""hi"""\r\n"line\nbreak"\r\n`
    );
  });

  it("renders null and undefined as empty cells", () => {
    expect(toCsv(["a", "b", "c"], [[null, undefined, 0]])).toBe(`${BOM}a,b,c\r\n,,0\r\n`);
  });

  it("neutralises spreadsheet formulas in text cells", () => {
    expect(toCsv(["v"], [["=HYPERLINK(\"x\")"], ["+1+1"], ["@SUM(A1)"], ["-cmd"], ["\tx"]])).toBe(
      "\uFEFFv\r\n\"'=HYPERLINK(\"\"x\"\")\"\r\n'+1+1\r\n'@SUM(A1)\r\n'-cmd\r\n'\tx\r\n"
    );
  });

  it("leaves real numbers alone, including negatives", () => {
    expect(toCsv(["a", "b", "c"], [[-5, "-5.00", "1,234.50"]])).toBe('\uFEFFa,b,c\r\n-5,-5.00,"1,234.50"\r\n');
  });
});
