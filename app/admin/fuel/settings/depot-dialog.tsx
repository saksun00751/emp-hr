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
import type { FuelDepot } from "@/lib/fuel/depots";
import type { FuelType } from "@/lib/fuel/fuel-types";
import { splitKeeperChoices, type KeeperChoice } from "@/lib/fuel/keeper-choices";
import { saveDepotAction, type FuelActionState } from "../actions";

export function DepotDialog({
  depot,
  fuelTypes,
  keeperCandidates,
}: {
  depot?: FuelDepot;
  fuelTypes: FuelType[];
  keeperCandidates: KeeperChoice[];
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
          key={depot ? [depot.id, depot.name, depot.fuelTypeId, depot.capacityLitres, depot.lowStockLitres, depot.openingBalanceLitres, depot.isActive, depot.keeperPersonIds.join(",")].join("|") : "new"}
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
          <KeeperPicker
            candidates={keeperCandidates}
            keeperPersonIds={depot?.keeperPersonIds ?? []}
            keeperNames={depot?.keeperNames ?? []}
          />
          {state.error && <p role="alert" className="text-sm text-red-600 dark:text-red-400">{state.error}</p>}
          <Button type="submit" disabled={pending} className="self-start">{pending ? "กำลังบันทึก..." : "บันทึก"}</Button>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function KeeperPicker({
  candidates,
  keeperPersonIds,
  keeperNames,
}: {
  candidates: KeeperChoice[];
  keeperPersonIds: string[];
  keeperNames: string[];
}) {
  const { checkedIds, stale } = splitKeeperChoices(candidates, keeperPersonIds, keeperNames);
  const [query, setQuery] = useState("");
  const q = query.trim().toLowerCase();
  const visible = q ? candidates.filter((c) => c.name.toLowerCase().includes(q)) : candidates;
  const checked = new Set(checkedIds);
  return (
    <fieldset className="flex flex-col gap-1">
      <legend className="text-sm font-medium">ผู้ดูแลคลัง (พนักงานที่เห็นเมนูจัดการคลังในแอป)</legend>
      {candidates.length > 8 && (
        <Input
          type="search"
          placeholder="ค้นหาชื่อพนักงาน"
          aria-label="ค้นหาผู้ดูแลคลัง"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
      )}
      <div className="flex max-h-48 flex-col gap-1 overflow-y-auto rounded-md border p-2">
        {stale.map((s) => (
          <label key={s.id} className="flex items-center gap-2 text-sm text-muted-foreground">
            <input type="checkbox" disabled />
            <span>{s.name} (ไม่ใช่พนักงานปัจจุบัน)</span>
          </label>
        ))}
        {/* Hidden by the search filter, not unmounted, so checked boxes still submit. */}
        {candidates.map((c) => (
          <label
            key={c.id}
            className={visible.includes(c) ? "flex items-center gap-2 text-sm" : "hidden"}
          >
            <input type="checkbox" name="keeperPersonIds" value={c.id} defaultChecked={checked.has(c.id)} />
            <span>{c.name}</span>
          </label>
        ))}
        {candidates.length === 0 && <p className="text-sm text-muted-foreground">ไม่มีพนักงานที่เลือกได้</p>}
        {candidates.length > 0 && visible.length === 0 && <p className="text-sm text-muted-foreground">ไม่พบชื่อที่ค้นหา</p>}
      </div>
      {stale.length > 0 && (
        <p className="text-xs text-muted-foreground">รายการสีเทาไม่ใช่พนักงานปัจจุบัน จะถูกนำออกจากผู้ดูแลเมื่อบันทึก</p>
      )}
    </fieldset>
  );
}
