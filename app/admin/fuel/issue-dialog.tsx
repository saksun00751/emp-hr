"use client";

import { useActionState, useEffect, useState } from "react";
import { submitKeepingInput } from "./keep-form";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import type { FuelIssue } from "@/lib/fuel/issues";
import { lastOdometerAction, saveIssueAction, type FuelActionState } from "./actions";
import { useFuelForm } from "./form-options-context";
import { fmtLitres, fmtMeter, nowLocalInput, toLocalInput } from "./format";

async function saveIssueWithToast(prev: FuelActionState, formData: FormData): Promise<FuelActionState> {
  const result = await saveIssueAction(prev, formData);
  // Toast here, not in an effect: the revalidation may unmount this dialog first.
  if (result.notice) toast.success(result.notice);
  return result;
}

export function IssueDialog({
  open,
  onOpenChange,
  issue,
  defaultDepotId,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  issue?: FuelIssue;
  defaultDepotId?: string;
}) {
  const { options } = useFuelForm();
  const [state, action, pending] = useActionState<FuelActionState, FormData>(saveIssueWithToast, {});
  // Fixed at mount: "now" would otherwise give the input a new default on each render.
  const [initialAt] = useState(() => (issue ? toLocalInput(issue.issuedAt) : nowLocalInput()));
  const [vehicleId, setVehicleId] = useState(issue?.vehicleId ?? "");
  const [employeeId, setEmployeeId] = useState(issue?.employeeId ?? "");
  const [lastOdometer, setLastOdometer] = useState<{ vehicleId: string; value: number | null } | null>(null);

  useEffect(() => {
    if (state.notice) {
      queueMicrotask(() => onOpenChange(false));
    }
  }, [state, onOpenChange]);

  useEffect(() => {
    if (!vehicleId) return;
    let cancelled = false;
    lastOdometerAction(vehicleId, issue?.id ?? null).then((value) => {
      if (!cancelled) setLastOdometer({ vehicleId, value });
    });
    return () => {
      cancelled = true;
    };
  }, [vehicleId, issue?.id]);

  // Only show a value fetched for the currently selected vehicle.
  const shownOdometer = lastOdometer?.vehicleId === vehicleId ? lastOdometer.value : null;

  function chooseVehicle(id: string) {
    setVehicleId(id);
    const assignee = options.vehicles.find((v) => v.id === id)?.assignedEmployeeId;
    if (assignee) setEmployeeId(assignee);
  }

  const editingInactiveDepot = issue && !options.depots.some((d) => d.id === issue.depotId);
  const editingUnknownEmployee = issue && !options.employees.some((p) => p.id === issue.employeeId);
  const editingRetiredVehicle = issue && !options.vehicles.some((v) => v.id === issue.vehicleId);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{issue ? "แก้ไขรายการจ่ายน้ำมัน" : "จ่ายน้ำมันเข้ารถ"}</DialogTitle>
        </DialogHeader>
        <form onSubmit={submitKeepingInput(action)} className="flex flex-col gap-3">
          {issue && <input type="hidden" name="id" value={issue.id} />}
          {issue?.photoPath && <input type="hidden" name="existingPhotoPath" value={issue.photoPath} />}

          <div className="flex flex-col gap-1">
            <Label htmlFor="depotId">คลัง</Label>
            <NativeSelect id="depotId" name="depotId" required defaultValue={issue?.depotId ?? defaultDepotId ?? ""}>
              <NativeSelectOption value="" disabled>
                เลือกคลัง
              </NativeSelectOption>
              {editingInactiveDepot && <NativeSelectOption value={issue.depotId}>คลังที่ปิดใช้งาน (เดิม)</NativeSelectOption>}
              {options.depots.map((d) => (
                <NativeSelectOption key={d.id} value={d.id}>
                  {d.name} · {d.fuelTypeName} · คงเหลือ {fmtLitres(d.balanceLitres)} ลิตร
                </NativeSelectOption>
              ))}
            </NativeSelect>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="flex flex-col gap-1">
              <Label htmlFor="vehicleId">รถ</Label>
              <NativeSelect id="vehicleId" name="vehicleId" required value={vehicleId} onChange={(e) => chooseVehicle(e.target.value)}>
                <NativeSelectOption value="" disabled>
                  เลือกรถ
                </NativeSelectOption>
                {editingRetiredVehicle && <NativeSelectOption value={issue.vehicleId}>รถที่ปลดระวาง (เดิม)</NativeSelectOption>}
                {options.vehicles.map((v) => (
                  <NativeSelectOption key={v.id} value={v.id}>
                    {v.label}
                  </NativeSelectOption>
                ))}
              </NativeSelect>
            </div>
            <div className="flex flex-col gap-1">
              <Label htmlFor="employeeId">ผู้รับน้ำมัน</Label>
              <NativeSelect id="employeeId" name="employeeId" required value={employeeId} onChange={(e) => setEmployeeId(e.target.value)}>
                <NativeSelectOption value="" disabled>
                  เลือกพนักงาน
                </NativeSelectOption>
                {editingUnknownEmployee && <NativeSelectOption value={issue.employeeId}>พนักงานเดิม</NativeSelectOption>}
                {options.employees.map((p) => (
                  <NativeSelectOption key={p.id} value={p.id}>
                    {p.name}
                  </NativeSelectOption>
                ))}
              </NativeSelect>
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="flex flex-col gap-1">
              <Label htmlFor="issuedAt">วันเวลาที่เติม</Label>
              <Input
                id="issuedAt"
                name="issuedAt"
                type="datetime-local"
                required
                defaultValue={initialAt}
              />
            </div>
            <div className="flex flex-col gap-1">
              <Label htmlFor="litres">จำนวน (ลิตร)</Label>
              <Input id="litres" name="litres" inputMode="decimal" required defaultValue={issue ? String(issue.litres) : ""} />
              {issue && issue.meterBefore !== null && issue.meterAfter !== null && (
                <p className="text-xs text-muted-foreground">
                  มิเตอร์ {fmtMeter(issue.meterBefore)} → {fmtMeter(issue.meterAfter)} (แก้ไขไม่ได้) — หากเปลี่ยนจำนวนลิตร
                  ระบบจะล้างค่ามิเตอร์นี้
                </p>
              )}
            </div>
          </div>

          <div className="flex flex-col gap-1">
            <Label htmlFor="odometer">เลขไมล์ / ชั่วโมงเครื่อง (ไม่บังคับ)</Label>
            <Input id="odometer" name="odometer" inputMode="decimal" defaultValue={issue?.odometer ?? ""} />
            {vehicleId && (
              <p className="text-xs text-muted-foreground">
                ครั้งก่อน: {shownOdometer === null ? "ยังไม่มีข้อมูล" : shownOdometer.toLocaleString("en-US")}
              </p>
            )}
          </div>

          <div className="flex flex-col gap-1">
            <Label htmlFor="photo">รูปหลักฐาน {issue?.photoPath ? "(มีรูปแล้ว — เลือกใหม่เพื่อแทนที่)" : "(ไม่บังคับ)"}</Label>
            <Input id="photo" name="photo" type="file" accept="image/jpeg,image/png,image/webp" capture="environment" />
            {issue && (issue.photoPath || issue.extraPhotoPaths.length > 0) && (
              <p className="flex flex-wrap gap-2 text-xs text-muted-foreground">
                รูปที่มี:
                {[issue.photoPath, ...issue.extraPhotoPaths].map((path, i) =>
                  path ? (
                    <a key={i} className="underline" href={`/admin/fuel/attachment/issue/${issue.id}?n=${i + 1}`} target="_blank">
                      รูป {i + 1}
                    </a>
                  ) : null
                )}
              </p>
            )}
          </div>

          <div className="flex flex-col gap-1">
            <Label htmlFor="note">หมายเหตุ</Label>
            <Input id="note" name="note" defaultValue={issue?.note ?? ""} />
          </div>

          {state.error && (
            <p role="alert" className="text-sm text-red-600 dark:text-red-400">
              {state.error}
            </p>
          )}
          <Button type="submit" disabled={pending} className="self-start">
            {pending ? "กำลังบันทึก..." : "บันทึก"}
          </Button>
        </form>
      </DialogContent>
    </Dialog>
  );
}
