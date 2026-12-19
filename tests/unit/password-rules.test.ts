import { describe, expect, it } from "vitest";
import { newPasswordError } from "@/lib/password-rules";

describe("newPasswordError", () => {
  it("accepts a matching password of at least 8 characters", () => {
    expect(newPasswordError("abcd1234", "abcd1234")).toBeNull();
  });

  it.each(["abcd-1234", "abcd 1234", "รหัสผ่าน1234"])("allows only English letters and digits, not %s", (password) => {
    expect(newPasswordError(password, password)).toContain("ภาษาอังกฤษและตัวเลขเท่านั้น");
  });

  it("explains in Thai which rule failed", () => {
    expect(newPasswordError("abc", "abc")).toContain("อย่างน้อย 8");
    expect(newPasswordError("abcd1234", "abcd1235")).toBe("รหัสผ่านไม่ตรงกัน");
    expect(newPasswordError("a".repeat(73), "a".repeat(73))).toContain("ไม่เกิน 72");
  });
});
