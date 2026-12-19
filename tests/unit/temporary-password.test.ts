import { describe, expect, it } from "vitest";
import { generateTemporaryPassword } from "@/lib/admins";

describe("generateTemporaryPassword", () => {
  it("is 8 easy-to-read characters with an uppercase, a lowercase and a digit", () => {
    for (let i = 0; i < 200; i++) {
      const password = generateTemporaryPassword();
      expect(password).toMatch(/^[A-HJ-NP-Za-km-np-z2-9]{8}$/);
      expect(password).toMatch(/[A-Z]/);
      expect(password).toMatch(/[a-z]/);
      expect(password).toMatch(/[2-9]/);
    }
  });
});
