/** Pure view helpers for the supplies back office (no I/O, safe to import anywhere). */

export type StockStatus = "out" | "low" | "ok";

/** out: nothing left; low: at or under the item's threshold (a threshold of 0 flags only an empty shelf). */
export function classifyStock(balance: number, lowStockThreshold: number): StockStatus {
  if (balance <= 0) return "out";
  if (balance <= lowStockThreshold) return "low";
  return "ok";
}

/** The pending list shows the longest-waiting request first; every other list is newest first. */
export function isOldestFirst(status: string | null): boolean {
  return status === "pending";
}
