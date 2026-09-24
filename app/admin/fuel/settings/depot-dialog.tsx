"use client";

import { useActionState, useEffect, useState } from "react";
import { submitKeepingInput } from "../keep-form";
import { Pencil, Plus } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import type { FuelDepot, LinkableVehicle } from "@/lib/fuel/depots";
import type { FuelType } from "@/lib/fuel/fuel-types";
import { saveDepotAction, type FuelActionState } from "../actions";

export function DepotDialog({
  depot,
  fuelTypes,
  vehicles,
}: {
  depot?: FuelDepot;
  fuelTypes: FuelType[];
  /** Vehicles free to link (not linked to any depot). The depot's own vehicle is added here. */
  vehicles: LinkableVehicle[];
}) {
  const [open, setOpen] = useState(false);
  const [state, action, pending] = useActionState<FuelActionState, FormData>(saveDepotAction, {});

  useEffect(() => {
    if (state.notice) {
      toast.success(state.notice);
      queueMicrotask(() => setOpen(false));
    }
  }, [state]);

  const typeChoices = depot && !fuelTypes.some((t) => t.id === depot.fuelTypeId)
    ? [{ id: depot.fuelTypeId, name: depot.fuelTypeName, isActive: false }, ...fuelTypes]
    : fuelTypes;

  const vehicleChoices =
    depot?.vehicleId && !vehicles.some((v) => v.id === depot.vehicleId)
      ? [{ id: depot.vehicleId, label: depot.vehicleLabel ?? "รถที่ผูกอยู่" }, ...vehicles]
      : vehicles;

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger
        render={
          depot ? (
            <Button size="sm" variant="outline"><Pencil /> แก้ไข</Button>
          ) : (
            <Button><Plus /> สร้างคลัง</Button>
          )
        }
      />
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{depot ? `แก้ไขคลัง ${depot.name}` : "สร้างคลังใหม่"}</DialogTitle>
        </DialogHeader>
        <form
          // Remount when the saved values change (revalidation after a save),
          // so uncontrolled defaultValues never change under a mounted input.
          key={depot ? [depot.id, depot.name, depot.fuelTypeId, depot.capacityLitres, depot.lowStockLitres, depot.openingBalanceLitres, depot.isActive, depot.vehicleId ?? ""].join("|") : "new"}
          onSubmit={submitKeepingInput(action)}
          className="flex flex-col gap-3"
        >
          {depot && <input type="hidden" name="id" value={depot.id} />}
          <input type="hidden" name="isActive" value={String(depot?.isActive ?? true)} />
          <div className="flex flex-col gap-1">
            <Label htmlFor="name">ชื่อคลัง</Label>
            <Input id="name" name="name" required defaultValue={depot?.name} />
          </div>
          <div className="flex flex-col gap-1">
            <Label htmlFor="fuelTypeId">ชนิดน้ำมัน</Label>
            <NativeSelect id="fuelTypeId" name="fuelTypeId" required defaultValue={depot?.fuelTypeId ?? ""}>
              <NativeSelectOption value="" disabled>เลือกชนิดน้ำมัน</NativeSelectOption>
              {typeChoices.map((t) => (
                <NativeSelectOption key={t.id} value={t.id}>{t.name}</NativeSelectOption>
              ))}
            </NativeSelect>
            {depot && depot.receivedLitres + depot.issuedLitres + depot.transferredInLitres + depot.transferredOutLitres > 0 && (
              <p className="text-xs text-muted-foreground">คลังนี้มีรายการแล้ว จึงเปลี่ยนชนิดน้ำมันไม่ได้</p>
            )}
          </div>
          <div className="grid gap-3 sm:grid-cols-3">
            <div className="flex flex-col gap-1">
              <Label htmlFor="capacityLitres">ความจุ (ลิตร)</Label>
              <Input id="capacityLitres" name="capacityLitres" inputMode="decimal" required defaultValue={depot?.capacityLitres} />
            </div>
            <div className="flex flex-col gap-1">
              <Label htmlFor="lowStockLitres">เตือนเมื่อต่ำกว่า</Label>
              <Input id="lowStockLitres" name="lowStockLitres" inputMode="decimal" required defaultValue={depot?.lowStockLitres ?? 0} />
            </div>
            <div className="flex flex-col gap-1">
              <Label htmlFor="openingBalanceLitres">ยอดยกมา</Label>
              <Input id="openingBalanceLitres" name="openingBalanceLitres" inputMode="decimal" required defaultValue={depot?.openingBalanceLitres ?? 0} />
            </div>
          </div>
          <div className="flex flex-col gap-1">
            <Label htmlFor="vehicleId">รถที่ผูกกับคลัง (ถังบรรทุก)</Label>
            <NativeSelect id="vehicleId" name="vehicleId" defaultValue={depot?.vehicleId ?? ""}>
              <NativeSelectOption value="">ไม่ผูก</NativeSelectOption>
              {vehicleChoices.map((v) => (
                <NativeSelectOption key={v.id} value={v.id}>{v.label}</NativeSelectOption>
              ))}
            </NativeSelect>
          </div>
          {state.error && <p role="alert" className="text-sm text-red-600 dark:text-red-400">{state.error}</p>}
          <Button type="submit" disabled={pending} className="self-start">{pending ? "กำลังบันทึก..." : "บันทึก"}</Button>
        </form>
      </DialogContent>
    </Dialog>
  );
}
