"use client";

import { useState } from "react";
import type { VehicleCatalogs } from "@/lib/vehicle-catalog";
import { Label } from "@/components/ui/label";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";

export interface CatalogDefaults {
  typeId?: string | null;
  brandId?: string | null;
  modelId?: string | null;
}

/** Type / brand / model pickers. Models are filtered by the chosen brand; inactive entries show only if already selected. */
export function VehicleCatalogFields({
  catalogs,
  defaults = {},
}: {
  catalogs: VehicleCatalogs;
  defaults?: CatalogDefaults;
}) {
  const [brandId, setBrandId] = useState(defaults.brandId ?? "");
  const [modelId, setModelId] = useState(defaults.modelId ?? "");
  const [typeId, setTypeId] = useState(defaults.typeId ?? "");
  const visible = <T extends { id: string; isActive: boolean }>(items: T[], current?: string | null) =>
    items.filter((item) => item.isActive || item.id === current);

  const models = visible(catalogs.models, defaults.modelId).filter((m) => m.brandId === brandId);

  return (
    <>
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="flex flex-col gap-1">
          <Label htmlFor="brandId">ยี่ห้อ</Label>
          <NativeSelect
            id="brandId"
            name="brandId"
            required
            value={brandId}
            onChange={(event) => {
              setBrandId(event.target.value);
              setModelId("");
            }}
          >
            <NativeSelectOption value="" disabled>
              เลือกยี่ห้อ
            </NativeSelectOption>
            {visible(catalogs.brands, defaults.brandId).map((b) => (
              <NativeSelectOption key={b.id} value={b.id}>
                {b.name}
              </NativeSelectOption>
            ))}
          </NativeSelect>
        </div>
        <div className="flex flex-col gap-1">
          <Label htmlFor="modelId">รุ่น</Label>
          <NativeSelect
            id="modelId"
            name="modelId"
            required
            value={modelId}
            onChange={(event) => setModelId(event.target.value)}
            disabled={!brandId}
          >
            <NativeSelectOption value="" disabled>
              {brandId ? "เลือกรุ่น" : "เลือกยี่ห้อก่อน"}
            </NativeSelectOption>
            {models.map((m) => (
              <NativeSelectOption key={m.id} value={m.id}>
                {m.name}
              </NativeSelectOption>
            ))}
          </NativeSelect>
        </div>
      </div>
      <div className="flex flex-col gap-1">
        <Label htmlFor="typeId">ประเภทรถ</Label>
        <NativeSelect
          id="typeId"
          name="typeId"
          required
          value={typeId}
          onChange={(event) => setTypeId(event.target.value)}
        >
          <NativeSelectOption value="" disabled>
            เลือกประเภท
          </NativeSelectOption>
          {visible(catalogs.types, defaults.typeId).map((t) => (
            <NativeSelectOption key={t.id} value={t.id}>
              {t.name}
            </NativeSelectOption>
          ))}
        </NativeSelect>
      </div>
    </>
  );
}
