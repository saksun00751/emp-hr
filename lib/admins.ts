import type { SupabaseClient } from "@supabase/supabase-js";
import { getCurrentProfile, usernameToSyntheticEmail, type Profile } from "./auth";
import { createServiceRoleSupabaseClient } from "./supabase/admin";
import { normalizeContactPhone } from "./contact-phone";

/**
 * Ticket 04: the full Owner-exclusive lifecycle for Admin accounts (create,
 * edit username, force-reset password, and deactivate/reactivate). Per
 * ADR-0003, none of this is delegable through the
 * permission matrix — it's hard-coded to `role = owner`.
 *
 * Enforcement is two layers, per the spec's "defense in depth" testing
 * decision and this ticket's own acceptance criteria:
 *
 * 1. Application code: every exported function here calls `requireOwner`
 *    first, which throws `NotOwnerError` before touching the database at
 *    all if the caller isn't an Owner.
 * 2. RLS: unlike tickets 02/03 (which route every `profiles` write through
 *    the service-role client, deliberately bypassing RLS), the actual
 *    `profiles` table reads/writes below go through the *caller's own*
 *    authenticated client (`supabase`, the same one passed in). This means
 *    the new `profiles_owner_*` policies (migration
 *    20260915055141_owner_manages_admins.sql) are a real second gate: even
 *    if `requireOwner` had a bug, or an Admin called
 *    `supabase.from("profiles")...` directly instead of going through this
 *    module at all, RLS still denies it. See
 *    tests/integration/admins.test.ts for a test that proves exactly that.
 *
 * The one operation that cannot go through RLS at all is anything touching
 * `auth.users` (creating the account, resetting its password) — Supabase's
 * Auth admin API is a service-role-only HTTP/RPC surface, not a table
 * query, so there is no RLS policy that could apply to it either way. That
 * part necessarily uses `createServiceRoleSupabaseClient()`, same as the
 * seed script.
 */
export class NotOwnerError extends Error {
  constructor() {
    super("เฉพาะเจ้าของระบบเท่านั้นที่จัดการบัญชีผู้ดูแลระบบได้");
    this.name = "NotOwnerError";
  }
}

async function requireOwner(supabase: SupabaseClient): Promise<Profile> {
  const profile = await getCurrentProfile(supabase);

  if (!profile || profile.role !== "owner" || profile.must_change_password) {
    throw new NotOwnerError();
  }

  return profile;
}

// No 0/O or 1/l/I, so the password can be read out or retyped without mistakes.
const PASSWORD_UPPERCASE = "ABCDEFGHJKLMNPQRSTUVWXYZ";
const PASSWORD_LOWERCASE = "abcdefghijkmnpqrstuvwxyz";
const PASSWORD_DIGITS = "23456789";
const TEMPORARY_PASSWORD_LENGTH = 8;

function randomIndex(length: number): number {
  return crypto.getRandomValues(new Uint32Array(1))[0] % length;
}

/**
 * Generates an 8-character temporary password for a newly created or reset
 * Admin account. Short enough to retype; the recipient is forced to change it
 * on first login (ticket 03). Always has an uppercase letter, a lowercase
 * letter and a digit.
 */
export function generateTemporaryPassword(): string {
  const groups = [PASSWORD_UPPERCASE, PASSWORD_LOWERCASE, PASSWORD_DIGITS];
  const all = groups.join("");
  const characters = groups.map((group) => group[randomIndex(group.length)]);
  while (characters.length < TEMPORARY_PASSWORD_LENGTH) {
    characters.push(all[randomIndex(all.length)]);
  }
  // Shuffle, so the guaranteed characters are not always in front.
  for (let i = characters.length - 1; i > 0; i--) {
    const j = randomIndex(i + 1);
    [characters[i], characters[j]] = [characters[j], characters[i]];
  }
  return characters.join("");
}

export interface AdminAccount {
  id: string;
  username: string;
  display_name: string;
  role: "owner" | "admin";
  contact_phone: string | null;
  must_change_password: boolean;
  is_active: boolean;
  permission_preset_id: number | null;
  created_at: string;
}

const ADMIN_ACCOUNT_COLUMNS =
  "id, username, display_name, role, contact_phone, must_change_password, is_active, permission_preset_id, created_at";

/** Lists every Admin account (not Owners), for the Owner-only admin list UI. */
export async function listAdmins(
  supabase: SupabaseClient
): Promise<AdminAccount[]> {
  await requireOwner(supabase);

  const { data, error } = await supabase
    .from("profiles")
    .select(ADMIN_ACCOUNT_COLUMNS)
    .eq("role", "admin")
    .order("created_at", { ascending: true });

  if (error) {
    throw new Error(error.message);
  }

  return (data ?? []) as AdminAccount[];
}

/** Lists every Owner account, shown read-only to Owners. */
export async function listOwners(
  supabase: SupabaseClient
): Promise<AdminAccount[]> {
  await requireOwner(supabase);

  const { data, error } = await supabase
    .from("profiles")
    .select(ADMIN_ACCOUNT_COLUMNS)
    .eq("role", "owner")
    .order("created_at", { ascending: true });

  if (error) {
    throw new Error(error.message);
  }

  return (data ?? []) as AdminAccount[];
}

export interface CreateAdminInput {
  /** Defaults to "admin". An Owner has full access to everything. */
  role?: "admin" | "owner";
  username: string;
  displayName?: string | null;
  contactPhone?: string | null;
}

export interface CreateAdminResult {
  id: string;
  username: string;
  temporaryPassword: string;
}

/**
 * Creates a new Admin account: a `auth.users` row with a generated
 * temporary password (via the service-role Auth admin API — unavoidable,
 * see module docstring) and a matching `profiles` row with
 * `must_change_password = true` (via the caller's own client, so the
 * `profiles_owner_insert_admin` RLS policy is the real gate on the row
 * itself).
 *
 * Per the spec, the temporary password is returned to the caller (the
 * Owner) to relay out-of-band — there is no email-based invite in this
 * phase.
 */
export async function createAdmin(
  supabase: SupabaseClient,
  input: CreateAdminInput
): Promise<CreateAdminResult> {
  await requireOwner(supabase);

  const username = input.username.trim().toLowerCase();
  const displayName = input.displayName?.trim() || username;
  if (!/^[a-z0-9_-]{3,30}$/.test(username)) {
    throw new Error("ชื่อผู้ใช้ต้องเป็นตัวอักษรภาษาอังกฤษ ตัวเลข ขีดล่าง หรือขีดกลาง ความยาว 3-30 ตัวอักษร");
  }
  if (displayName.length > 100) {
    throw new Error("ชื่อที่ใช้แสดงต้องมีความยาวไม่เกิน 100 ตัวอักษร");
  }

  const contactPhone = normalizeContactPhone(input.contactPhone);

  const temporaryPassword = generateTemporaryPassword();
  const email = usernameToSyntheticEmail(username);

  const serviceRole = createServiceRoleSupabaseClient();
  const { data: userData, error: createUserError } =
    await serviceRole.auth.admin.createUser({
      email,
      password: temporaryPassword,
      email_confirm: true,
    });

  if (createUserError || !userData?.user) {
    throw new Error(
      createUserError?.message ?? "ไม่สามารถสร้างบัญชีผู้ใช้สำหรับผู้ดูแลระบบได้"
    );
  }

  const { error: profileError } = await supabase.from("profiles").insert({
    id: userData.user.id,
    username,
    display_name: displayName,
    role: input.role ?? "admin",
    contact_phone: contactPhone,
    must_change_password: true,
  });

  if (profileError) {
    // Best-effort cleanup, mirroring scripts/seed-owner.mjs, so a failed
    // profile insert (e.g. duplicate username) doesn't leave an orphaned
    // auth.users row with no matching profile behind.
    await serviceRole.auth.admin.deleteUser(userData.user.id);
    throw new Error(profileError.message);
  }

  return { id: userData.user.id, username, temporaryPassword };
}

export async function updateAdminContactPhone(
  supabase: SupabaseClient,
  adminId: string,
  contactPhoneInput: string | null
): Promise<AdminAccount> {
  await requireOwner(supabase);
  const contactPhone = normalizeContactPhone(contactPhoneInput);
  const { data, error } = await supabase.from("profiles")
    .update({ contact_phone: contactPhone })
    .eq("id", adminId).eq("role", "admin")
    .select(ADMIN_ACCOUNT_COLUMNS).maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) throw new Error("ไม่พบบัญชีผู้ดูแลระบบนี้");
  return data as AdminAccount;
}

export async function updateAdminDisplayName(
  supabase: SupabaseClient,
  adminId: string,
  displayNameInput: string
): Promise<AdminAccount> {
  await requireOwner(supabase);
  const displayName = displayNameInput.trim();
  if (!displayName || displayName.length > 100) {
    throw new Error("ชื่อที่ใช้แสดงต้องมีความยาว 1-100 ตัวอักษร");
  }
  const { data, error } = await supabase.from("profiles")
    .update({ display_name: displayName })
    .eq("id", adminId).eq("role", "admin")
    .select(ADMIN_ACCOUNT_COLUMNS).maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) throw new Error("ไม่พบบัญชีผู้ดูแลระบบนี้");
  return data as AdminAccount;
}

/**
 * Edits an Admin's username. Keeps `auth.users.email` (the synthetic
 * login email, derived from username) in sync via the service-role Auth
 * admin API, since `signInWithUsername` re-derives that email from the
 * *current* username on every login — if only `profiles.username` changed,
 * the Admin would be permanently locked out (their real auth email would
 * no longer match what login derives).
 *
 * Scoped to `role = "admin"` rows only (both here and in the RLS policy):
 * an Owner cannot use this to rename another Owner.
 */
export async function updateAdminUsername(
  supabase: SupabaseClient,
  adminId: string,
  newUsername: string
): Promise<AdminAccount> {
  await requireOwner(supabase);

  const username = newUsername.trim().toLowerCase();
  if (!/^[a-z0-9_-]{3,30}$/.test(username)) {
    throw new Error("ชื่อผู้ใช้ต้องเป็นตัวอักษรภาษาอังกฤษ ตัวเลข ขีดล่าง หรือขีดกลาง ความยาว 3-30 ตัวอักษร");
  }

  const { data: target } = await supabase
    .from("profiles")
    .select(ADMIN_ACCOUNT_COLUMNS)
    .eq("id", adminId)
    .eq("role", "admin")
    .maybeSingle();
  if (!target) throw new Error("ไม่พบบัญชีผู้ดูแลระบบนี้");

  const serviceRole = createServiceRoleSupabaseClient();
  const { error: updateAuthError } = await serviceRole.auth.admin.updateUserById(
    adminId,
    { email: usernameToSyntheticEmail(username), email_confirm: true }
  );

  if (updateAuthError) {
    throw new Error(updateAuthError.message);
  }

  const { data, error } = await supabase
    .from("profiles")
    .update({ username })
    .eq("id", adminId)
    .eq("role", "admin")
    .select(ADMIN_ACCOUNT_COLUMNS)
    .single();
  if (error || !data) {
    // Compensate if the profile write failed after Auth succeeded.
    await serviceRole.auth.admin.updateUserById(adminId, {
      email: usernameToSyntheticEmail(target.username),
      email_confirm: true,
    });
    throw new Error(error?.message ?? "ไม่สามารถอัปเดตโปรไฟล์ผู้ดูแลระบบได้");
  }
  return data as AdminAccount;
}

export interface ResetAdminPasswordResult {
  id: string;
  temporaryPassword: string;
}

/**
 * Force-resets an Admin's password: a new generated temporary password on
 * the `auth.users` row (service-role Auth admin API), and
 * `must_change_password` set back to `true` on the `profiles` row (via the
 * caller's own client — RLS-gated).
 */
export async function resetAdminPassword(
  supabase: SupabaseClient,
  adminId: string
): Promise<ResetAdminPasswordResult> {
  await requireOwner(supabase);

  const { data: target } = await supabase
    .from("profiles")
    .select("id")
    .eq("id", adminId)
    .eq("role", "admin")
    .maybeSingle();
  if (!target) throw new Error("ไม่พบบัญชีผู้ดูแลระบบนี้");

  const temporaryPassword = generateTemporaryPassword();
  const serviceRole = createServiceRoleSupabaseClient();

  const { error: updateAuthError } = await serviceRole.auth.admin.updateUserById(
    adminId,
    { password: temporaryPassword }
  );

  if (updateAuthError) {
    throw new Error(updateAuthError.message);
  }

  const { data, error } = await supabase
    .from("profiles")
    .update({ must_change_password: true })
    .eq("id", adminId)
    .eq("role", "admin")
    .select("id")
    .maybeSingle();

  if (error) {
    throw new Error(error.message);
  }

  if (!data) throw new Error("ไม่พบบัญชีผู้ดูแลระบบนี้");

  return { id: adminId, temporaryPassword };
}

/**
 * Deactivates or reactivates an Admin account (`is_active`). See the
 * migration's comment for why this ticket chose a reversible flag,
 * enforced at login by `lib/auth.ts#signInWithUsername`, over a hard
 * delete of the `auth.users`/`profiles` rows.
 */
export async function setAdminActive(
  supabase: SupabaseClient,
  adminId: string,
  isActive: boolean
): Promise<AdminAccount> {
  await requireOwner(supabase);

  const { data, error } = await supabase
    .from("profiles")
    .update({ is_active: isActive })
    .eq("id", adminId)
    .eq("role", "admin")
    .select(ADMIN_ACCOUNT_COLUMNS)
    .maybeSingle();

  if (error) {
    throw new Error(error.message);
  }

  if (!data) {
    throw new Error("ไม่พบบัญชีผู้ดูแลระบบนี้");
  }

  return data as AdminAccount;
}

/**
 * Permanently deletes an Admin account: the `profiles` row (via the
 * caller's own client — RLS-gated) and the underlying `auth.users` row
 * (service-role Auth admin API, unavoidable). Offered alongside
 * `setAdminActive` per the ticket's "deactivate or delete" wording, but
 * the Owner-only UI defaults to deactivation (see migration comment for
 * why); this exists for an Owner who explicitly wants the account gone.
 */
export async function deleteAdmin(
  supabase: SupabaseClient,
  adminId: string
): Promise<void> {
  await requireOwner(supabase);

  const { data, error } = await supabase
    .from("profiles")
    .delete()
    .eq("id", adminId)
    .eq("role", "admin")
    .select("id")
    .maybeSingle();

  if (error) {
    throw new Error(error.message);
  }

  if (!data) {
    throw new Error("ไม่พบบัญชีผู้ดูแลระบบนี้");
  }

  const serviceRole = createServiceRoleSupabaseClient();
  const { error: deleteAuthError } = await serviceRole.auth.admin.deleteUser(
    adminId
  );

  if (deleteAuthError) {
    throw new Error(deleteAuthError.message);
  }
}
