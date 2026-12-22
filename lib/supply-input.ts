import { SupplyError } from "./supply-errors";

export const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const MAX_LINE_QTY = 100000;
export const MAX_LINES = 30;
export const MAX_REASON = 2000;

export interface SupplyLineInput {
  itemId: string;
  qty: number;
}

const invalid = (message: string) => new SupplyError("invalid_request", message);

/** Validates `[{ item_id, qty }]` from a request body or form; `min: 0` allows reduced approvals. */
export function parseLines(raw: unknown, options: { min?: number } = {}): SupplyLineInput[] {
  const min = options.min ?? 1;
  if (!Array.isArray(raw) || raw.length < 1 || raw.length > MAX_LINES) {
    throw invalid(`กรุณาเลือกของ 1-${MAX_LINES} รายการ`);
  }
  const seen = new Set<string>();
  return raw.map((entry) => {
    const e = entry as { item_id?: unknown; qty?: unknown } | null;
    // Lower-cased: the database compares ids as text, and uuids may arrive in upper case.
    const itemId = typeof e?.item_id === "string" ? e.item_id.toLowerCase() : "";
    const qty =
      typeof e?.qty === "number" ? e.qty : typeof e?.qty === "string" && /^\d+$/.test(e.qty) ? Number(e.qty) : NaN;
    if (!UUID_RE.test(itemId)) throw invalid("รหัสของไม่ถูกต้อง");
    if (!Number.isInteger(qty) || qty < min || qty > MAX_LINE_QTY) {
      throw invalid(`จำนวนต้องเป็นจำนวนเต็ม ${min}-${MAX_LINE_QTY}`);
    }
    if (seen.has(itemId)) throw invalid("เลือกของซ้ำกัน");
    seen.add(itemId);
    return { itemId, qty };
  });
}

export function parseReason(raw: unknown): string {
  const reason = typeof raw === "string" ? raw.trim() : "";
  if (!reason) throw invalid("กรุณาระบุเหตุผลการเบิก");
  if (reason.length > MAX_REASON) throw invalid(`เหตุผลยาวเกิน ${MAX_REASON} ตัวอักษร`);
  return reason;
}

export function parseClientRequestId(raw: unknown): string | null {
  if (raw == null || raw === "") return null;
  if (typeof raw !== "string" || !UUID_RE.test(raw)) throw invalid("client_request_id ไม่ถูกต้อง");
  return raw;
}

export const toRpcLines = (lines: SupplyLineInput[]) => lines.map((l) => ({ item_id: l.itemId, qty: l.qty }));
