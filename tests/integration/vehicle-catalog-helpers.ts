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
    const wanted = name.trim().toLowerCase();
    async function lookup() {
      let query = admin.from(table).select("id, name");
      for (const [key, value] of Object.entries(extra)) query = query.eq(key, value as string);
      const res = await query;
      if (res.error) throw res.error;
      return (res.data ?? []).find((r) => String(r.name).trim().toLowerCase() === wanted) ?? null;
    }
    const found = await lookup();
    if (found) return { id: found.id as string, name: found.name as string };
    const created = await admin.from(table).insert({ name, ...extra }).select("id, name").single();
    if (created.error || !created.data) {
      if (created.error?.code === "23505") {
        const raced = await lookup();
        if (raced) return { id: raced.id as string, name: raced.name as string };
      }
      throw created.error ?? new Error(`seed ${table} failed`);
    }
    return { id: created.data.id as string, name: created.data.name as string };
  }

  const type = await findOrCreate("vehicle_types", typeName);
  const brand = await findOrCreate("vehicle_brands", brandName);
  const model = await findOrCreate("vehicle_models", modelName, { brand_id: brand.id });
  return {
    typeId: type.id,
    typeName: type.name,
    brandId: brand.id,
    brandName: brand.name,
    modelId: model.id,
    modelName: model.name,
  };
}
