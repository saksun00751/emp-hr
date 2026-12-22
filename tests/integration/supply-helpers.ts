// tests/integration/supply-helpers.ts
import { signEmployeeAppAccessToken } from "@/lib/employee-app-auth";
import { signInWithUsername, usernameToSyntheticEmail } from "@/lib/auth";
import { createServiceRoleSupabaseClient } from "@/lib/supabase/admin";
import { createServerSupabaseClient } from "@/lib/supabase/server";

export const unique = (prefix: string) => `${prefix}-${crypto.randomUUID().slice(0, 8)}`;
const PASSWORD = "Sup3r-Secret!";

async function seedAccount(username: string, role: "owner" | "admin") {
  const db = createServiceRoleSupabaseClient();
  const createUser = () =>
    db.auth.admin.createUser({ email: usernameToSyntheticEmail(username), password: PASSWORD, email_confirm: true });
  let result = await createUser();
  // Local GoTrue occasionally answers "invalid response from upstream"; retry a few times.
  for (let attempt = 0; result.error && attempt < 3; attempt++) result = await createUser();
  const { data, error } = result;
  if (error || !data.user) throw error ?? new Error("seed failed");
  const { error: profileError } = await db.from("profiles").insert({ id: data.user.id, username, role });
  if (profileError) throw profileError;
  return data.user.id as string;
}

async function signedIn(username: string) {
  let lastError: unknown;
  for (let attempt = 0; attempt < 4; attempt++) {
    const supabase = createServerSupabaseClient();
    try {
      await signInWithUsername(username, PASSWORD, supabase);
      return supabase;
    } catch (error) {
      lastError = error; // transient local GoTrue 502s
    }
  }
  throw lastError;
}

export async function ownerClient() {
  const username = unique("owner");
  await seedAccount(username, "owner");
  return signedIn(username);
}

export async function adminClient(actions: Array<"create" | "read" | "update" | "delete">) {
  const username = unique("admin");
  const id = await seedAccount(username, "admin");
  if (actions.length) {
    const { error } = await createServiceRoleSupabaseClient()
      .from("permission_grants")
      .insert(actions.map((action) => ({ admin_id: id, resource: "supplies", action, granted: true })));
    if (error) throw error;
  }
  return signedIn(username);
}

export async function seedPerson() {
  const { data, error } = await createServiceRoleSupabaseClient()
    .from("people")
    .insert({ first_name: "ทดสอบ", last_name: unique("เบิก") })
    .select("id")
    .single();
  if (error || !data) throw error ?? new Error("seed person failed");
  return { personId: data.id as string, token: await signEmployeeAppAccessToken(data.id) };
}

/** A category + unit + item, optionally pre-stocked through a receipt movement. */
export async function seedItem(options: { stock?: number; name?: string; threshold?: number; active?: boolean } = {}) {
  const db = createServiceRoleSupabaseClient();
  const category = await db.from("supply_categories").insert({ name: unique("หมวด") }).select("id").single();
  const unit = await db.from("supply_units").insert({ name: unique("หน่วย") }).select("id").single();
  if (category.error || unit.error) throw category.error ?? unit.error;
  const item = await db
    .from("supply_items")
    .insert({
      name: options.name ?? unique("ของ"),
      category_id: category.data.id,
      unit_id: unit.data.id,
      low_stock_threshold: options.threshold ?? 0,
      is_active: options.active ?? true,
    })
    .select("id, name")
    .single();
  if (item.error || !item.data) throw item.error ?? new Error("seed item failed");
  if (options.stock) {
    const { error } = await db.from("supply_movements").insert({ item_id: item.data.id, kind: "receipt", qty: options.stock });
    if (error) throw error;
  }
  return { itemId: item.data.id as string, name: item.data.name as string, categoryId: category.data.id as string, unitId: unit.data.id as string };
}

export async function stockOf(itemId: string): Promise<number> {
  const { data, error } = await createServiceRoleSupabaseClient().from("supply_item_stock").select("balance").eq("item_id", itemId).single();
  if (error || !data) throw error ?? new Error("no stock row");
  return data.balance as number;
}
