import type { SupabaseClient } from "@supabase/supabase-js";
import { signInWithUsername, usernameToSyntheticEmail } from "@/lib/auth";
import type { Action } from "@/lib/permissions";
import { createServiceRoleSupabaseClient } from "@/lib/supabase/admin";
import { createServerSupabaseClient } from "@/lib/supabase/server";

/** Shared seeding for tests/integration/fuel-*.test.ts. Local Supabase only. */
export const PASSWORD = "Fuel-test-password-1";

export function unique(prefix: string) {
  return `${prefix}-${crypto.randomUUID().slice(0, 8)}`;
}

async function seedProfile(role: "owner" | "admin") {
  const admin = createServiceRoleSupabaseClient();
  const username = unique(`fuel-${role}`);
  const { data, error } = await admin.auth.admin.createUser({
    email: usernameToSyntheticEmail(username),
    password: PASSWORD,
    email_confirm: true,
  });
  if (error || !data.user) throw error ?? new Error("createUser failed");
  const { error: profileError } = await admin
    .from("profiles")
    .insert({ id: data.user.id, username, role, display_name: username });
  if (profileError) throw profileError;
  return { id: data.user.id, username };
}

async function signIn(username: string): Promise<SupabaseClient> {
  const supabase = createServerSupabaseClient();
  await signInWithUsername(username, PASSWORD, supabase);
  return supabase;
}

export async function ownerSession() {
  const { id, username } = await seedProfile("owner");
  return { id, supabase: await signIn(username) };
}

export async function adminSession(grants: Array<[resource: "fuel_stock" | "fuel_records", action: Action]>) {
  const { id, username } = await seedProfile("admin");
  if (grants.length) {
    const { error } = await createServiceRoleSupabaseClient()
      .from("permission_grants")
      .insert(grants.map(([resource, action]) => ({ admin_id: id, resource, action, granted: true })));
    if (error) throw error;
  }
  return { id, supabase: await signIn(username) };
}

export async function seedFuelType(name = unique("น้ำมัน")) {
  const { data, error } = await createServiceRoleSupabaseClient()
    .from("fuel_types")
    .insert({ name })
    .select("id")
    .single();
  if (error || !data) throw error ?? new Error("seed fuel type failed");
  return data.id as string;
}

export async function seedPerson() {
  const { data, error } = await createServiceRoleSupabaseClient()
    .from("people")
    .insert({ first_name: unique("ชื่อ"), last_name: "ทดสอบ" })
    .select("id")
    .single();
  if (error || !data) throw error ?? new Error("seed person failed");
  return data.id as string;
}

export async function seedVehicle(isActive = true) {
  const { data, error } = await createServiceRoleSupabaseClient()
    .from("vehicles")
    .insert({
      brand: "Isuzu",
      model: "D-Max",
      license_plate: unique("ทท"),
      vehicle_type: "pickup",
      is_active: isActive,
    })
    .select("id")
    .single();
  if (error || !data) throw error ?? new Error("seed vehicle failed");
  return data.id as string;
}
