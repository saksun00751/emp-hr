"use client";

import { useActionState, useEffect, useRef, useState } from "react";
import { createEmployeeAction, type EmployeesActionState } from "./actions";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Plus } from "lucide-react";
import {
  EMPLOYEE_PREFIXES,
  EMPLOYMENT_STATUSES,
  EMPLOYMENT_STATUS_LABELS,
} from "@/lib/employees";
import { ThaiAddressFields } from "./thai-address-fields";
import type { ThaiProvince } from "@/lib/thai-addresses";
import { DatePicker } from "@/components/ui/date-picker";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import type { Department } from "@/lib/departments";
import { DepartmentPositionFields } from "./department-position-fields";
import { toast } from "sonner";
import { Progress } from "@/components/ui/progress";

const initialState: EmployeesActionState = {};

export function CreateEmployeeForm({
  departments,
  thaiAddresses,
}: {
  departments: Department[];
  thaiAddresses: ThaiProvince[];
}) {
  const [open, setOpen] = useState(false);
  const [step, setStep] = useState(1);
  const formRef = useRef<HTMLFormElement>(null);
  const [state, action, pending] = useActionState(
    createEmployeeAction,
    initialState
  );

  useEffect(() => {
    if (state.notice) {
      toast.success(state.notice);
      formRef.current?.reset();
      queueMicrotask(() => { setStep(1); setOpen(false); });
    } else if (state.error) {
      toast.error(state.error);
    }
  }, [state.notice, state.error]);

  return (
    <Dialog open={open} onOpenChange={(nextOpen) => { setOpen(nextOpen); if (!nextOpen) setStep(1); }}>
      <DialogTrigger
        render={
          <Button variant="outline">
            <Plus /> เพิ่มพนักงาน
          </Button>
        }
      />
      <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>เพิ่มพนักงาน</DialogTitle>
          <DialogDescription>กรอกข้อมูลพนักงานใหม่แบบเต็มรูปแบบ</DialogDescription>
        </DialogHeader>
        <div className="space-y-2"><div className="flex justify-between text-xs font-medium text-muted-foreground"><span>ขั้นตอน {step} จาก 3</span><span>{step === 1 ? "ข้อมูลส่วนตัว" : step === 2 ? "ที่อยู่และผู้ติดต่อ" : "ข้อมูลการจ้างงาน"}</span></div><Progress value={(step / 3) * 100} /></div>
        <form ref={formRef} action={action} className="flex flex-col gap-6">
          <fieldset data-step="1" className={step === 1 ? "flex flex-col gap-3" : "hidden"}>
            <legend className="mb-1 text-sm font-semibold text-blue-600 dark:text-blue-400">ข้อมูลส่วนตัว</legend>
            <div className="grid gap-3 sm:grid-cols-3">
              <div className="flex flex-col gap-1">
                <Label htmlFor="prefix">คำนำหน้า</Label>
                <NativeSelect id="prefix" name="prefix" defaultValue="">
                  <NativeSelectOption value="">เลือกคำนำหน้า</NativeSelectOption>
                  {EMPLOYEE_PREFIXES.map((prefix) => (
                    <NativeSelectOption key={prefix} value={prefix}>{prefix}</NativeSelectOption>
                  ))}
                </NativeSelect>
              </div>
              <div className="flex flex-col gap-1 sm:col-span-1">
                <Label htmlFor="firstName">ชื่อ</Label>
                <Input id="firstName" name="firstName" required />
              </div>
              <div className="flex flex-col gap-1">
                <Label htmlFor="lastName">นามสกุล</Label>
                <Input id="lastName" name="lastName" required />
              </div>
            </div>
            <div className="grid gap-3 sm:grid-cols-3">
              <div className="flex flex-col gap-1">
                <Label htmlFor="nickname">ชื่อเล่น</Label>
                <Input id="nickname" name="nickname" />
              </div>
              <div className="flex flex-col gap-1">
                <Label htmlFor="dateOfBirth">วันเกิด</Label>
                <DatePicker id="dateOfBirth" name="dateOfBirth" />
              </div>
              <div className="flex flex-col gap-1">
                <Label htmlFor="nationality">สัญชาติ</Label>
                <Input id="nationality" name="nationality" placeholder="ไทย" />
              </div>
            </div>
            <div className="grid gap-3 sm:grid-cols-3">
              <div className="flex flex-col gap-1">
                <Label htmlFor="email">อีเมลส่วนตัว</Label>
                <Input id="email" name="email" type="email" />
              </div>
              <div className="flex flex-col gap-1">
                <Label htmlFor="phone">เบอร์โทรศัพท์</Label>
                <Input id="phone" name="phone" required />
              </div>
            </div>
            <div className="grid gap-3 sm:grid-cols-3">
              <div className="flex flex-col gap-1">
                <Label htmlFor="appPassword">รหัสผ่านเข้าใช้งาน APP</Label>
                <Input id="appPassword" name="appPassword" autoComplete="off" required minLength={6} />
                <p className="text-xs text-slate-500">
                  เบอร์โทรศัพท์ด้านบนจะเป็นชื่อผู้ใช้ พนักงานต้องเปลี่ยนรหัสผ่านนี้เองตอนเข้าใช้งาน APP ครั้งแรก
                </p>
              </div>
            </div>
          </fieldset>

          <fieldset data-step="2" className={step === 2 ? "flex flex-col gap-3" : "hidden"}>
            <legend className="mb-1 text-sm font-semibold text-blue-600 dark:text-blue-400">ที่อยู่</legend>
            <div className="grid gap-3 sm:grid-cols-3">
              <div className="flex flex-col gap-1">
                <Label htmlFor="addressHouseNumber">บ้านเลขที่</Label>
                <Input id="addressHouseNumber" name="addressHouseNumber" />
              </div>
              <div className="flex flex-col gap-1">
                <Label htmlFor="addressRoad">ถนน</Label>
                <Input id="addressRoad" name="addressRoad" />
              </div>
              <div className="flex flex-col gap-1">
                <Label htmlFor="addressSoi">ซอย</Label>
                <Input id="addressSoi" name="addressSoi" />
              </div>
            </div>
            <ThaiAddressFields addresses={thaiAddresses} />
          </fieldset>

          <fieldset data-step="2" className={step === 2 ? "flex flex-col gap-3" : "hidden"}>
            <legend className="mb-1 text-sm font-semibold text-blue-600 dark:text-blue-400">เอกสารประจำตัว</legend>
            <p className="text-xs text-slate-500">เลขเอกสารจะถูกเข้ารหัสก่อนบันทึก ระบบจะไม่แสดงค่าที่บันทึกไว้แล้วกลับมาอีก</p>
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="flex flex-col gap-1">
                <Label htmlFor="identityDocumentType">ประเภทเอกสาร</Label>
                <NativeSelect id="identityDocumentType" name="identityDocumentType" defaultValue="">
                  <NativeSelectOption value="">ไม่ระบุ</NativeSelectOption>
                  <NativeSelectOption value="thai_id">บัตรประชาชน</NativeSelectOption>
                  <NativeSelectOption value="passport">พาสปอร์ต</NativeSelectOption>
                </NativeSelect>
              </div>
              <div className="flex flex-col gap-1">
                <Label htmlFor="identityDocumentNumber">เลขเอกสาร</Label>
                <Input id="identityDocumentNumber" name="identityDocumentNumber" autoComplete="off" />
              </div>
            </div>
          </fieldset>

          <fieldset data-step="2" className={step === 2 ? "flex flex-col gap-3" : "hidden"}>
            <legend className="mb-1 text-sm font-semibold text-blue-600 dark:text-blue-400">ผู้ติดต่อฉุกเฉิน</legend>
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="flex flex-col gap-1">
                <Label htmlFor="emergencyContactName">ชื่อ</Label>
                <Input id="emergencyContactName" name="emergencyContactName" />
              </div>
              <div className="flex flex-col gap-1">
                <Label htmlFor="emergencyContactRelationship">ความสัมพันธ์</Label>
                <Input id="emergencyContactRelationship" name="emergencyContactRelationship" />
              </div>
              <div className="flex flex-col gap-1">
                <Label htmlFor="emergencyContactPhone">เบอร์โทรศัพท์</Label>
                <Input id="emergencyContactPhone" name="emergencyContactPhone" />
              </div>
            </div>
          </fieldset>

          <fieldset data-step="3" className={step === 3 ? "flex flex-col gap-3" : "hidden"}>
            <legend className="mb-1 text-sm font-semibold text-blue-600 dark:text-blue-400">ข้อมูลการจ้างงาน</legend>
            <div className="grid gap-3 sm:grid-cols-2">
              <DepartmentPositionFields departments={departments} />
            </div>
            <div className="grid gap-3 sm:grid-cols-3">
              <div className="flex flex-col gap-1">
                <Label htmlFor="startDate">วันที่เริ่มงาน</Label>
                <DatePicker id="startDate" name="startDate" required />
              </div>
              <div className="flex flex-col gap-1">
                <Label htmlFor="probationEndDate">วันสิ้นสุดทดลองงาน</Label>
                <DatePicker id="probationEndDate" name="probationEndDate" />
              </div>
              <div className="flex flex-col gap-1">
                <Label htmlFor="status">สถานะ</Label>
                <NativeSelect id="status" name="status" defaultValue="probation">
                  {EMPLOYMENT_STATUSES.map((status) => (
                    <NativeSelectOption key={status} value={status}>{EMPLOYMENT_STATUS_LABELS[status]}</NativeSelectOption>
                  ))}
                </NativeSelect>
              </div>
            </div>
            <div className="flex flex-col gap-1">
              <Label htmlFor="statusReason">หมายเหตุสถานะ (ไม่บังคับ)</Label>
              <Input id="statusReason" name="statusReason" />
            </div>
          </fieldset>

          {state.error && (
            <p role="alert" className="text-sm text-red-600 dark:text-red-400">
              {state.error}
            </p>
          )}
          <div className="flex items-center justify-between gap-3 border-t pt-4">
            <Button type="button" variant="outline" disabled={step === 1 || pending} onClick={() => setStep((value) => Math.max(1, value - 1))}>ย้อนกลับ</Button>
            {step < 3 ? <Button type="button" onClick={() => { const groups = formRef.current?.querySelectorAll<HTMLFieldSetElement>(`fieldset[data-step="${step}"]`); const invalid = groups ? Array.from(groups).find((group) => !group.checkValidity()) : undefined; if (invalid) invalid.reportValidity(); else setStep((value) => Math.min(3, value + 1)); }}>ถัดไป</Button> : <Button type="submit" disabled={pending}>{pending ? "กำลังเพิ่ม..." : "เพิ่มพนักงาน"}</Button>}
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
