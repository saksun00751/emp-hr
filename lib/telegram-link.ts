import { createHash } from "node:crypto";
import { createServiceRoleSupabaseClient } from "./supabase/admin";

/**
 * Owner/Admin self-registration as a Telegram approver. emp-api sends a
 * one-time link on `/start`; signing in here and confirming it writes
 * `telegram_approvers`. Both tables are service-role only.
 */

export interface TelegramCode {
  telegramUserId: string;
  label: string;
}

export interface TelegramLinkStore {
  /** Unexpired code, left in place. */
  findCode(codeHash: string): Promise<TelegramCode | null>;
  /** Unexpired code, deleted in the same statement so it works once. */
  consumeCode(codeHash: string): Promise<TelegramCode | null>;
  /** One Telegram per profile: the new one replaces any earlier one. */
  saveLink(telegramUserId: string, profileId: string): Promise<void>;
  findLink(profileId: string): Promise<{ telegramUserId: string } | null>;
  removeLink(profileId: string): Promise<void>;
}

const CODE_PATTERN = /^[A-Za-z0-9_-]{32}$/;

export function hashLinkCode(code: string): string {
  return createHash("sha256").update(code).digest("hex");
}

/** The only path login may return to; anything else would be an open redirect. */
export function safeNextPath(next: string | null | undefined): string | null {
  return next && /^\/telegram-link\?code=[A-Za-z0-9_-]{32}$/.test(next) ? next : null;
}

export async function findTelegramCode(store: TelegramLinkStore, code: string): Promise<TelegramCode | null> {
  return CODE_PATTERN.test(code) ? store.findCode(hashLinkCode(code)) : null;
}

export async function confirmTelegramLink(
  store: TelegramLinkStore,
  profile: { id: string; role: "owner" | "admin"; is_active: boolean },
  code: string
): Promise<boolean> {
  if (!profile.is_active || !CODE_PATTERN.test(code)) return false;
  const found = await store.consumeCode(hashLinkCode(code));
  if (!found) return false;
  await store.saveLink(found.telegramUserId, profile.id);
  return true;
}

function toCode(row: { telegram_user_id: string; telegram_label: string } | null): TelegramCode | null {
  return row ? { telegramUserId: row.telegram_user_id, label: row.telegram_label } : null;
}

export function telegramLinkStore(): TelegramLinkStore {
  const db = createServiceRoleSupabaseClient();
  const check = (error: { message: string } | null) => {
    if (error) throw new Error(error.message);
  };
  return {
    async findCode(codeHash) {
      const { data, error } = await db.from("telegram_link_codes").select("telegram_user_id, telegram_label")
        .eq("code_hash", codeHash).gt("expires_at", new Date().toISOString()).maybeSingle();
      check(error);
      return toCode(data);
    },
    async consumeCode(codeHash) {
      const { data, error } = await db.from("telegram_link_codes").delete()
        .eq("code_hash", codeHash).gt("expires_at", new Date().toISOString())
        .select("telegram_user_id, telegram_label").maybeSingle();
      check(error);
      return toCode(data);
    },
    async saveLink(telegramUserId, profileId) {
      check((await db.from("telegram_approvers").delete().eq("profile_id", profileId).neq("telegram_user_id", telegramUserId)).error);
      check((await db.from("telegram_approvers").upsert({
        telegram_user_id: telegramUserId, profile_id: profileId, is_active: true, updated_at: new Date().toISOString(),
      })).error);
    },
    async findLink(profileId) {
      const { data, error } = await db.from("telegram_approvers").select("telegram_user_id")
        .eq("profile_id", profileId).eq("is_active", true).limit(1).maybeSingle();
      check(error);
      return data ? { telegramUserId: data.telegram_user_id as string } : null;
    },
    async removeLink(profileId) {
      check((await db.from("telegram_approvers").delete().eq("profile_id", profileId)).error);
    },
  };
}
