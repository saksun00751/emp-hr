import type { SupabaseClient } from "@supabase/supabase-js";

export interface ThaiSubdistrict {
  name: string;
  postalCode: string;
}

export interface ThaiDistrict {
  name: string;
  subdistricts: ThaiSubdistrict[];
}

export interface ThaiProvince {
  name: string;
  districts: ThaiDistrict[];
}

interface ProvinceRow {
  name_th: string;
  thai_districts: {
    name_th: string;
    thai_subdistricts: {
      name_th: string;
      postal_code: string;
    }[];
  }[];
}

/** Loads the read-only Thai address hierarchy seeded by the database migration. */
export async function listThaiAddresses(
  supabase: SupabaseClient
): Promise<ThaiProvince[]> {
  const { data, error } = await supabase
    .from("thai_provinces")
    .select(`
      name_th,
      thai_districts (
        name_th,
        thai_subdistricts (name_th, postal_code)
      )
    `);

  if (error) throw error;

  return ((data ?? []) as ProvinceRow[])
    .map((province) => ({
      name: province.name_th,
      districts: province.thai_districts
        .map((district) => ({
          name: district.name_th,
          subdistricts: district.thai_subdistricts
            .map((subdistrict) => ({
              name: subdistrict.name_th,
              postalCode: subdistrict.postal_code,
            }))
            .sort((a, b) => a.name.localeCompare(b.name, "th")),
        }))
        .sort((a, b) => a.name.localeCompare(b.name, "th")),
    }))
    .sort((a, b) => a.name.localeCompare(b.name, "th"));
}
