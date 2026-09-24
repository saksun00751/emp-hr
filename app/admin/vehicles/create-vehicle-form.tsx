"use client";

import { useActionState, useEffect, useRef, useState } from "react";
import { createVehicleAction, type VehiclesActionState } from "./actions";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Plus } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { DatePicker } from "@/components/ui/date-picker";
import type { VehicleCatalogs } from "@/lib/vehicle-catalog";
import { VehicleCatalogFields } from "./vehicle-catalog-fields";
import { toast } from "sonner";

const initialState: VehiclesActionState = {};

export function CreateVehicleForm({ catalogs }: { catalogs: VehicleCatalogs }) {
  const [open, setOpen] = useState(false);
  const formRef = useRef<HTMLFormElement>(null);
  const [state, action, pending] = useActionState(createVehicleAction, initialState);

  useEffect(() => {
    if (state.notice) {
      toast.success(state.notice);
      formRef.current?.reset();
      queueMicrotask(() => setOpen(false));
    } else if (state.error) {
      toast.error(state.error);
    }
  }, [state.notice, state.error]);

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger
        render={
          <Button>
            <Plus /> เพิ่มรถ
          </Button>
        }
      />
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>เพิ่มรถบริษัท</DialogTitle>
        </DialogHeader>
        <form ref={formRef} action={action} className="flex flex-col gap-3">
          <VehicleCatalogFields catalogs={catalogs} />
          <div className="flex flex-col gap-1">
            <Label htmlFor="licensePlate">ทะเบียนรถ</Label>
            <Input id="licensePlate" name="licensePlate" required />
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="flex flex-col gap-1">
              <Label htmlFor="taxExpiryDate">วันหมดอายุป้ายภาษี</Label>
              <DatePicker id="taxExpiryDate" name="taxExpiryDate" />
            </div>
            <div className="flex flex-col gap-1">
              <Label htmlFor="insuranceExpiryDate">วันหมดอายุ พรบ</Label>
              <DatePicker id="insuranceExpiryDate" name="insuranceExpiryDate" />
            </div>
          </div>
          {state.error && (
            <p role="alert" className="text-sm text-red-600 dark:text-red-400">
              {state.error}
            </p>
          )}
          <Button type="submit" disabled={pending} className="self-start">
            {pending ? "กำลังเพิ่ม..." : "เพิ่มรถ"}
          </Button>
        </form>
      </DialogContent>
    </Dialog>
  );
}
