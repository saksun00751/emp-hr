"use client";

import { useActionState, useEffect, useState } from "react";
import type { Vehicle } from "@/lib/vehicles";
import { VEHICLE_TYPES, VEHICLE_TYPE_LABELS } from "@/lib/vehicles";
import { isExpiringSoonOrPast } from "@/lib/vehicle-expiry";
import {
  assignVehicleAction,
  retireVehicleAction,
  updateVehicleAction,
  type VehiclesActionState,
} from "./actions";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { DatePicker } from "@/components/ui/date-picker";
import { toast } from "sonner";

const initialState: VehiclesActionState = {};

interface EmployeeOption {
  id: string;
  name: string;
}

export function VehicleRow({
  vehicle,
  employees,
  canUpdate,
  canDelete,
}: {
  vehicle: Vehicle;
  employees: EmployeeOption[];
  canUpdate: boolean;
  canDelete: boolean;
}) {
  const [editing, setEditing] = useState(false);
  const [updateState, updateAction, updatePending] = useActionState(updateVehicleAction, initialState);
  const [assignState, assignAction, assignPending] = useActionState(assignVehicleAction, initialState);
  const [retireState, retireAction, retirePending] = useActionState(retireVehicleAction, initialState);

  useEffect(() => {
    if (updateState.notice) {
      toast.success(updateState.notice);
      queueMicrotask(() => setEditing(false));
    } else if (updateState.error) {
      toast.error(updateState.error);
    }
  }, [updateState.notice, updateState.error]);

  useEffect(() => {
    if (assignState.notice) toast.success(assignState.notice);
    else if (assignState.error) toast.error(assignState.error);
  }, [assignState.notice, assignState.error]);

  useEffect(() => {
    if (retireState.notice) toast.success(retireState.notice);
    else if (retireState.error) toast.error(retireState.error);
  }, [retireState.notice, retireState.error]);

  const assignedEmployee = employees.find((employee) => employee.id === vehicle.assignedEmployeeId);
  const expiringTax = isExpiringSoonOrPast(vehicle.taxExpiryDate);
  const expiringInsurance = isExpiringSoonOrPast(vehicle.insuranceExpiryDate);
  const warn = expiringTax || expiringInsurance;

  return (
    <li
      className={
        "admin-panel flex flex-col gap-3 p-4" +
        (warn ? " border-red-300 bg-red-50 dark:border-red-900 dark:bg-red-950/30" : "")
      }
    >
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="font-semibold text-slate-800 dark:text-slate-100">
            {vehicle.brand} {vehicle.model}
          </p>
          <p className="text-sm text-slate-600 dark:text-slate-300">{vehicle.licensePlate}</p>
          <p className="text-xs text-muted-foreground">{VEHICLE_TYPE_LABELS[vehicle.vehicleType]}</p>
        </div>
        <div className="flex gap-2">
          {canUpdate && (
            <Dialog open={editing} onOpenChange={setEditing}>
              <DialogTrigger render={<Button type="button" variant="outline" size="sm" />}>แก้ไข</DialogTrigger>
              <DialogContent className="sm:max-w-lg">
                <DialogHeader>
                  <DialogTitle>แก้ไขข้อมูลรถ</DialogTitle>
                </DialogHeader>
                <form action={updateAction} className="flex flex-col gap-3">
                  <Input type="hidden" name="vehicleId" value={vehicle.id} />
                  <div className="grid gap-3 sm:grid-cols-2">
                    <div className="flex flex-col gap-1">
                      <Label>ยี่ห้อ</Label>
                      <Input name="brand" defaultValue={vehicle.brand} required />
                    </div>
                    <div className="flex flex-col gap-1">
                      <Label>รุ่น</Label>
                      <Input name="model" defaultValue={vehicle.model} required />
                    </div>
                  </div>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <div className="flex flex-col gap-1">
                      <Label>ทะเบียนรถ</Label>
                      <Input name="licensePlate" defaultValue={vehicle.licensePlate} required />
                    </div>
                    <div className="flex flex-col gap-1">
                      <Label>ประเภทรถ</Label>
                      <NativeSelect name="vehicleType" defaultValue={vehicle.vehicleType}>
                        {VEHICLE_TYPES.map((type) => (
                          <NativeSelectOption key={type} value={type}>
                            {VEHICLE_TYPE_LABELS[type]}
                          </NativeSelectOption>
                        ))}
                      </NativeSelect>
                    </div>
                  </div>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <div className="flex flex-col gap-1">
                      <Label>วันหมดอายุป้ายภาษี</Label>
                      <DatePicker name="taxExpiryDate" defaultValue={vehicle.taxExpiryDate} />
                    </div>
                    <div className="flex flex-col gap-1">
                      <Label>วันหมดอายุ พรบ</Label>
                      <DatePicker name="insuranceExpiryDate" defaultValue={vehicle.insuranceExpiryDate} />
                    </div>
                  </div>
                  {updateState.error && (
                    <p role="alert" className="text-sm text-red-600 dark:text-red-400">
                      {updateState.error}
                    </p>
                  )}
                  <Button type="submit" disabled={updatePending} className="self-start">
                    {updatePending ? "กำลังบันทึก..." : "บันทึก"}
                  </Button>
                </form>
              </DialogContent>
            </Dialog>
          )}
          {canDelete && (
            <AlertDialog>
              <AlertDialogTrigger render={<Button type="button" variant="destructive" size="sm" />}>
                ปลดระวาง
              </AlertDialogTrigger>
              <AlertDialogContent>
                <AlertDialogHeader>
                  <AlertDialogTitle>ปลดระวาง {vehicle.brand} {vehicle.model}?</AlertDialogTitle>
                  <AlertDialogDescription>
                    รถจะไม่แสดงในรายการอีก การดำเนินการนี้ไม่สามารถย้อนกลับได้
                    {vehicle.assignedEmployeeId && " (ต้องเลิกผูกพนักงานก่อน)"}
                  </AlertDialogDescription>
                </AlertDialogHeader>
                <AlertDialogFooter>
                  <AlertDialogCancel>ยกเลิก</AlertDialogCancel>
                  <form action={retireAction}>
                    <Input type="hidden" name="vehicleId" value={vehicle.id} />
                    <Button type="submit" disabled={retirePending} variant="destructive" className="w-full">
                      {retirePending ? "กำลังปลดระวาง..." : "ยืนยันปลดระวาง"}
                    </Button>
                  </form>
                </AlertDialogFooter>
              </AlertDialogContent>
            </AlertDialog>
          )}
        </div>
      </div>

      <div className="flex flex-wrap gap-3 text-xs">
        <span className={expiringTax ? "font-semibold text-red-600 dark:text-red-400" : "text-muted-foreground"}>
          ป้ายภาษี: {vehicle.taxExpiryDate ?? "ไม่ระบุ"}
        </span>
        <span className={expiringInsurance ? "font-semibold text-red-600 dark:text-red-400" : "text-muted-foreground"}>
          พรบ: {vehicle.insuranceExpiryDate ?? "ไม่ระบุ"}
        </span>
      </div>

      {canUpdate ? (
        <form action={assignAction} className="flex items-end gap-2 border-t pt-3">
          <Input type="hidden" name="vehicleId" value={vehicle.id} />
          <div className="flex flex-1 flex-col gap-1">
            <Label>พนักงานที่ใช้อยู่</Label>
            <NativeSelect name="employeeId" defaultValue={vehicle.assignedEmployeeId ?? ""}>
              <NativeSelectOption value="">ไม่ผูกกับพนักงาน (รถว่าง)</NativeSelectOption>
              {employees.map((employee) => (
                <NativeSelectOption key={employee.id} value={employee.id}>
                  {employee.name}
                </NativeSelectOption>
              ))}
            </NativeSelect>
          </div>
          <Button type="submit" variant="outline" disabled={assignPending}>
            {assignPending ? "กำลังบันทึก..." : "บันทึกการผูก"}
          </Button>
        </form>
      ) : (
        <p className="border-t pt-3 text-xs text-muted-foreground">
          พนักงานที่ใช้อยู่: {assignedEmployee?.name ?? "ไม่ผูกกับพนักงาน"}
        </p>
      )}
    </li>
  );
}
