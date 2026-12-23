import { describe, expect, it } from "vitest";
import { APP_MENUS, disabledFrom } from "@/lib/app-menus";

describe("disabledFrom", () => {
  it("is every menu left switched off, ignoring unknown keys", () => {
    const enabled = APP_MENUS.map((menu) => menu.key).filter((key) => key !== "leave" && key !== "fuel");
    expect(disabledFrom([...enabled, "bogus"])).toEqual(["leave", "fuel"]);
  });
});
