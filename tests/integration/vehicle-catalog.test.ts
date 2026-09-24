import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  createCatalogItem,
  listAllCatalogs,
  PermissionDeniedError,
  renameCatalogItem,
  setCatalogItemActive,
} from "@/lib/vehicle-catalog";
import { createServiceRoleSupabaseClient } from "@/lib/supabase/admin";
import { adminSession, ownerSession, unique } from "./fuel-helpers";

/** Integration tests for lib/vehicle-catalog.ts against the local Supabase. */

describe("catalog CRUD", () => {
  it("creates a brand and a model under it, and lists them", async () => {
    const { supabase } = await ownerSession();
    const brand = await createCatalogItem(supabase, "brand", { name: unique("ยี่ห้อ") });
    const model = await createCatalogItem(supabase, "model", { name: unique("รุ่น"), brandId: brand.id });
    expect(model.brandId).toBe(brand.id);

    const catalogs = await listAllCatalogs(supabase);
    expect(catalogs.brands.some((b) => b.id === brand.id)).toBe(true);
    expect(catalogs.models.find((m) => m.id === model.id)?.brandId).toBe(brand.id);
  });

  it("requires a brand for a model", async () => {
    const { supabase } = await ownerSession();
    await expect(createCatalogItem(supabase, "model", { name: unique("รุ่น") })).rejects.toThrow(
      "กรุณาเลือกยี่ห้อของรุ่นรถ"
    );
  });

  it("rejects duplicate names case-insensitively, but allows the same model name under another brand", async () => {
    const { supabase } = await ownerSession();
    const name = unique("Brand");
    const brandA = await createCatalogItem(supabase, "brand", { name });
    await expect(createCatalogItem(supabase, "brand", { name: name.toUpperCase() })).rejects.toThrow(
      "มียี่ห้อรถชื่อนี้อยู่แล้ว"
    );
    const brandB = await createCatalogItem(supabase, "brand", { name: unique("Brand") });
    const modelName = unique("Model");
    await createCatalogItem(supabase, "model", { name: modelName, brandId: brandA.id });
    await expect(createCatalogItem(supabase, "model", { name: modelName, brandId: brandA.id })).rejects.toThrow(
      "มีรุ่นรถชื่อนี้อยู่แล้ว"
    );
    await expect(createCatalogItem(supabase, "model", { name: modelName, brandId: brandB.id })).resolves.toBeDefined();
  });

  it("deactivates and reactivates an entry", async () => {
    const { supabase } = await ownerSession();
    const type = await createCatalogItem(supabase, "type", { name: unique("ประเภท") });
    await setCatalogItemActive(supabase, "type", type.id, false);
    expect((await listAllCatalogs(supabase)).types.find((t) => t.id === type.id)?.isActive).toBe(false);
    await setCatalogItemActive(supabase, "type", type.id, true);
    expect((await listAllCatalogs(supabase)).types.find((t) => t.id === type.id)?.isActive).toBe(true);
  });

  it("renaming a brand or model updates the label on vehicles that use it", async () => {
    const { supabase } = await ownerSession();
    const admin = createServiceRoleSupabaseClient();
    const brand = await createCatalogItem(supabase, "brand", { name: unique("เดิม") });
    const model = await createCatalogItem(supabase, "model", { name: unique("รุ่นเดิม"), brandId: brand.id });
    const type = await createCatalogItem(supabase, "type", { name: unique("ประเภท") });

    const inserted = await admin
      .from("vehicles")
      .insert({ license_plate: unique("ทท"), brand_id: brand.id, model_id: model.id, type_id: type.id })
      .select("id, brand, model")
      .single();
    expect(inserted.error).toBeNull();
    expect(inserted.data).toMatchObject({ brand: brand.name, model: model.name });

    const newBrand = unique("ใหม่");
    const newModel = unique("รุ่นใหม่");
    await renameCatalogItem(supabase, "brand", brand.id, newBrand);
    await renameCatalogItem(supabase, "model", model.id, newModel);

    const after = await admin.from("vehicles").select("brand, model").eq("id", inserted.data!.id).single();
    expect(after.data).toEqual({ brand: newBrand, model: newModel });
  });

  it("DB constraint: refuses a vehicle whose model belongs to a different brand", async () => {
    const { supabase } = await ownerSession();
    const admin = createServiceRoleSupabaseClient();
    const brandA = await createCatalogItem(supabase, "brand", { name: unique("A") });
    const brandB = await createCatalogItem(supabase, "brand", { name: unique("B") });
    const modelOfB = await createCatalogItem(supabase, "model", { name: unique("M"), brandId: brandB.id });
    const { error } = await admin
      .from("vehicles")
      .insert({ license_plate: unique("ทท"), brand_id: brandA.id, model_id: modelOfB.id });
    expect(error?.code).toBe("23503");
  });
});

describe("catalog service errors", () => {
  it("rejects a model with an unknown or malformed brand id", async () => {
    const { supabase } = await ownerSession();
    await expect(
      createCatalogItem(supabase, "model", { name: unique("รุ่น"), brandId: randomUUID() })
    ).rejects.toThrow("ไม่พบยี่ห้อที่เลือก");
    await expect(createCatalogItem(supabase, "model", { name: unique("รุ่น"), brandId: "abc" })).rejects.toThrow(
      "รหัสที่ระบุไม่ถูกต้อง"
    );
  });

  it("rejects renaming to a name another entry already has", async () => {
    const { supabase } = await ownerSession();
    const a = await createCatalogItem(supabase, "brand", { name: unique("ก") });
    const b = await createCatalogItem(supabase, "brand", { name: unique("ข") });
    await expect(renameCatalogItem(supabase, "brand", b.id, a.name.toUpperCase())).rejects.toThrow(
      "มียี่ห้อรถชื่อนี้อยู่แล้ว"
    );
  });

  it("rejects rename / activate for an unknown id", async () => {
    const { supabase } = await ownerSession();
    await expect(renameCatalogItem(supabase, "type", randomUUID(), unique("x"))).rejects.toThrow("ไม่พบประเภทรถนี้");
    await expect(setCatalogItemActive(supabase, "model", randomUUID(), false)).rejects.toThrow("ไม่พบรุ่นรถนี้");
  });
});

describe("catalog permissions", () => {
  it("denies an Admin with no vehicles grants", async () => {
    const { supabase } = await adminSession([]);
    await expect(listAllCatalogs(supabase)).rejects.toThrow(PermissionDeniedError);
    await expect(createCatalogItem(supabase, "brand", { name: unique("ยี่ห้อ") })).rejects.toThrow(PermissionDeniedError);
  });

  it("lets an Admin with vehicles:read list but not create or rename", async () => {
    const { supabase: owner } = await ownerSession();
    const brand = await createCatalogItem(owner, "brand", { name: unique("ยี่ห้อ") });
    const { supabase } = await adminSession([["vehicles", "read"]]);
    expect((await listAllCatalogs(supabase)).brands.some((b) => b.id === brand.id)).toBe(true);
    await expect(createCatalogItem(supabase, "brand", { name: unique("ยี่ห้อ") })).rejects.toThrow(PermissionDeniedError);
    await expect(renameCatalogItem(supabase, "brand", brand.id, unique("ใหม่"))).rejects.toThrow(PermissionDeniedError);
    await expect(setCatalogItemActive(supabase, "brand", brand.id, false)).rejects.toThrow(PermissionDeniedError);
  });

  it("lets an Admin with vehicles:create and vehicles:update write", async () => {
    const { supabase } = await adminSession([
      ["vehicles", "read"],
      ["vehicles", "create"],
      ["vehicles", "update"],
    ]);
    const brand = await createCatalogItem(supabase, "brand", { name: unique("ยี่ห้อ") });
    const newName = unique("เปลี่ยน");
    await renameCatalogItem(supabase, "brand", brand.id, newName);
    await setCatalogItemActive(supabase, "brand", brand.id, false);
    const after = (await listAllCatalogs(supabase)).brands.find((b) => b.id === brand.id);
    expect(after).toMatchObject({ name: newName, isActive: false });
  });
});
