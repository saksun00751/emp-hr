"use client";

import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import type { SupplyLookup } from "@/lib/supply-catalog";
import { LookupSection } from "./lookup-section";

/** Rename, deactivate or delete categories and units (they are created inline when adding an item). */
export function LookupsDialog({ categories, units, canCreate, canUpdate, canDelete }: {
  categories: SupplyLookup[]; units: SupplyLookup[]; canCreate: boolean; canUpdate: boolean; canDelete: boolean;
}) {
  return <Dialog>
    <DialogTrigger render={<Button type="button" variant="outline" />}>จัดการประเภทและหน่วย</DialogTrigger>
    <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-3xl">
      <DialogHeader><DialogTitle>จัดการประเภทและหน่วยนับ</DialogTitle></DialogHeader>
      <div className="grid gap-4 md:grid-cols-2">
        <LookupSection title="ประเภท" table="supply_categories" rows={categories} canCreate={canCreate} canUpdate={canUpdate} canDelete={canDelete} />
        <LookupSection title="หน่วยนับ" table="supply_units" rows={units} canCreate={canCreate} canUpdate={canUpdate} canDelete={canDelete} />
      </div>
    </DialogContent>
  </Dialog>;
}
