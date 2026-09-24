import { createServiceRoleSupabaseClient } from "@/lib/supabase/admin";

export interface SeededCatalog {
  typeId: string;
  typeName: string;
  brandId: string;
  brandName: string;
  modelId: string;
  modelName: string;
}

/**
 * Find-or-create a type / brand / model by exact name (service role, local DB
 * only). Reusing names across calls keeps tests that pass fixed labels like
 * "Toyota" from tripping the case-insensitive unique indexes.
 */
export async function seedCatalog(
  names: { typeName?: string; brandName?: string; modelName?: string } = {}
): Promise<SeededCatalog> {
  const admin = createServiceRoleSupabaseClient();
  const typeName = names.typeName ?? "กระบะ";
  const brandName = names.brandName ?? "Toyota";
  const modelName = names.modelName ?? "Hilux";

  async function findOrCreate(table: string, name: string, extra: Record<string, unknown> = {}) {
    let query = admin.from(table).select("id").eq("name", name);
    for (const [key, value] of Object.entries(extra)) query = query.eq(key, value as string);
    const found = await query.maybeSingle();
    if (found.error) throw found.error;
    if (found.data) return found.data.id as string;
    const created = await admin.from(table).insert({ name, ...extra }).select("id").single();
    if (created.error || !created.data) throw created.error ?? new Error(`seed ${table} failed`);
    return created.data.id as string;
  }

  const typeId = await findOrCreate("vehicle_types", typeName);
  const brandId = await findOrCreate("vehicle_brands", brandName);
  const modelId = await findOrCreate("vehicle_models", modelName, { brand_id: brandId });
  return { typeId, typeName, brandId, brandName, modelId, modelName };
}
