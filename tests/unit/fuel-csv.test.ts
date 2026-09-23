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
});
