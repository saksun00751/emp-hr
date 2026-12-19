"use client";

import { useActionState, useEffect, useRef, useState } from "react";
import {
  BriefcaseBusiness,
  Check,
  ContactRound,
  FileBadge,
  KeyRound,
  MapPin,
  Pencil,
  ReceiptText,
  Save,
  UserRound,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { DatePicker } from "@/components/ui/date-picker";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import type { Department } from "@/lib/departments";
import {
  EMPLOYEE_PREFIXES,
  EMPLOYMENT_STATUSES,
  type Employee,
  type EmploymentStatus,
} from "@/lib/employees";
import type { ThaiProvince } from "@/lib/thai-addresses";
import {
  resetEmployeeAppPasswordAction,
  updateEmployeeAction,
  uploadPayslipAction,
  type EmployeesActionState,
} from "./actions";
import { DepartmentPositionFields } from "./department-position-fields";
import { ThaiAddressFields } from "./thai-address-fields";

type EditSection =
  | "personal"
  | "address"
  | "identity"
  | "emergency"
  | "employment"
  | "access";

const initialState: EmployeesActionState = {};

export function EditEmployeeDialog({
  employee,
  departments,
  statusLabels,
  thaiAddresses,
}: {
  employee: Employee;
  departments: Department[];
  statusLabels: Record<EmploymentStatus, string>;
  thaiAddresses: ThaiProvince[];
}) {
  const [open, setOpen] = useState(false);
  const [section, setSection] = useState<EditSection>("personal");
  const [updateState, updateAction, updatePending] = useActionState(
    updateEmployeeAction,
    initialState
  );
  const [resetPasswordState, resetPasswordAction, resetPasswordPending] =
    useActionState(resetEmployeeAppPasswordAction, initialState);
  const [payslipState, payslipAction, payslipPending] = useActionState(
    uploadPayslipAction,
    initialState
  );
  const resetPasswordFormRef = useRef<HTMLFormElement>(null);
  const payslipFormRef = useRef<HTMLFormElement>(null);

  useEffect(() => {
    if (updateState.notice) {
      toast.success(updateState.notice);
      queueMicrotask(() => {
        setSection("personal");
        setOpen(false);
      });
    } else if (updateState.error) {
      toast.error(updateState.error);
    }
  }, [updateState.notice, updateState.error]);

  useEffect(() => {
    if (resetPasswordState.notice) {
      toast.success(resetPasswordState.notice);
      resetPasswordFormRef.current?.reset();
    } else if (resetPasswordState.error) {
      toast.error(resetPasswordState.error);
    }
  }, [resetPasswordState.notice, resetPasswordState.error]);

  useEffect(() => {
    if (payslipState.notice) {
      toast.success(payslipState.notice);
      payslipFormRef.current?.reset();
    } else if (payslipState.error) {
      toast.error(payslipState.error);
    }
  }, [payslipState.notice, payslipState.error]);

  const sections: Array<{
    id: EditSection;
    label: string;
    icon: typeof UserRound;
    complete: boolean;
  }> = [
    {
      id: "personal",
      label: "ข้อมูลส่วนตัว",
      icon: UserRound,
      complete: Boolean(employee.firstName && employee.lastName && employee.phone),
    },
    {
      id: "address",
      label: "ที่อยู่และการติดต่อ",
      icon: MapPin,
      complete: Boolean(employee.addressProvince && employee.addressPostalCode),
    },
    {
      id: "identity",
      label: "เอกสารประจำตัว",
      icon: FileBadge,
      complete: employee.hasIdentityDocument,
    },
    {
      id: "emergency",
      label: "ผู้ติดต่อฉุกเฉิน",
      icon: ContactRound,
      complete: Boolean(employee.emergencyContactName && employee.emergencyContactPhone),
    },
    {
      id: "employment",
      label: "ข้อมูลการจ้างงาน",
      icon: BriefcaseBusiness,
      complete: Boolean(employee.departmentId && employee.positionId && employee.startDate),
    },
    {
      id: "access",
      label: "แอป รถ และสลิป",
      icon: KeyRound,
      complete: Boolean(employee.appUsername),
    },
  ];
  const selectedSection = sections.find((item) => item.id === section) ?? sections[0];
  const SelectedIcon = selectedSection.icon;

  return (
    <Dialog
      open={open}
      onOpenChange={(nextOpen) => {
        setOpen(nextOpen);
        if (!nextOpen) setSection("personal");
      }}
    >
      <Button
        type="button"
        variant="outline"
        size="icon"
        aria-label={`แก้ไข ${employee.name}`}
        title="แก้ไข"
        onClick={() => {
          setSection("personal");
          setOpen(true);
        }}
      >
        <Pencil />
      </Button>

      <DialogContent className="max-h-[92vh] overflow-hidden p-0 sm:max-w-5xl">
        <DialogHeader className="border-b border-primary/15 px-5 py-5 pr-12 sm:px-7">
          <DialogTitle className="text-xl">แก้ไขข้อมูลพนักงาน</DialogTitle>
          <DialogDescription>
            {employee.name} · {employee.employeeCode}
          </DialogDescription>
        </DialogHeader>

        <div className="grid min-h-0 lg:grid-cols-[230px_minmax(0,1fr)]">
          <nav
            aria-label="หมวดข้อมูลพนักงาน"
            className="border-b border-primary/10 bg-muted/35 p-3 lg:border-b-0 lg:border-r lg:p-4"
          >
            <div className="flex gap-2 overflow-x-auto pb-1 lg:flex-col lg:overflow-visible lg:pb-0">
              {sections.map(({ id, label, icon: Icon, complete }) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => setSection(id)}
                  aria-current={section === id ? "page" : undefined}
                  className={`flex min-w-max items-center gap-3 rounded-lg px-3 py-2.5 text-left text-sm transition-colors lg:w-full ${
                    section === id
                      ? "bg-primary text-primary-foreground shadow-sm"
                      : "text-muted-foreground hover:bg-background hover:text-foreground"
                  }`}
                >
                  <Icon className="size-4" />
                  <span className="flex-1">{label}</span>
                  {complete && <Check className="size-3.5 opacity-75" />}
                </button>
              ))}
            </div>
            <div className="mt-5 hidden border-t border-primary/10 pt-4 lg:block">
              <p className="text-xs font-medium">
                ข้อมูลครบ {sections.filter((item) => item.complete).length} จาก {sections.length} หมวด
              </p>
              <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-primary/10">
                <div
                  className="h-full rounded-full bg-primary transition-[width]"
                  style={{
                    width: `${(sections.filter((item) => item.complete).length / sections.length) * 100}%`,
                  }}
                />
              </div>
            </div>
          </nav>

          <div className="min-h-0">
              <form
                key={JSON.stringify(employee)}
                action={updateAction}
                className={section === "access" ? "hidden" : "flex min-h-0 flex-col"}
              >
                <Input type="hidden" name="personId" value={employee.id} />
                <Input type="hidden" name="employmentId" value={employee.employmentId} />
                <Input type="hidden" name="position" value={employee.position} />

                <div className="max-h-[58vh] overflow-y-auto px-5 py-6 sm:px-7">
                  <div className="mb-6 flex items-start justify-between gap-4 border-b border-primary/10 pb-5">
                    <div className="flex items-start gap-3">
                      <span className="flex size-9 items-center justify-center rounded-lg bg-primary/10 text-primary">
                        <SelectedIcon className="size-4" />
                      </span>
                      <div>
                        <h3 className="font-semibold">{selectedSection.label}</h3>
                        <p className="mt-1 text-xs text-muted-foreground">
                          แสดงเฉพาะข้อมูลในหมวดที่เลือก
                        </p>
                      </div>
                    </div>
                    <span
                      className={`shrink-0 text-xs font-medium ${
                        selectedSection.complete
                          ? "text-emerald-600 dark:text-emerald-400"
                          : "text-amber-600 dark:text-amber-400"
                      }`}
                    >
                      {selectedSection.complete ? "ข้อมูลครบแล้ว" : "ควรตรวจสอบเพิ่มเติม"}
                    </span>
                  </div>

                  <fieldset
                    hidden={section !== "personal"}
                    className="animate-in fade-in slide-in-from-right-1 space-y-4 duration-150"
                  >
                    <div className="grid gap-4 sm:grid-cols-3">
                      <div className="space-y-2">
                        <Label>คำนำหน้า</Label>
                        <NativeSelect name="prefix" defaultValue={employee.prefix ?? ""}>
                          <NativeSelectOption value="">เลือกคำนำหน้า</NativeSelectOption>
                          {EMPLOYEE_PREFIXES.map((prefix) => (
                            <NativeSelectOption key={prefix} value={prefix}>{prefix}</NativeSelectOption>
                          ))}
                        </NativeSelect>
                      </div>
                      <div className="space-y-2"><Label>ชื่อ</Label><Input name="firstName" defaultValue={employee.firstName} required={section === "personal"} /></div>
                      <div className="space-y-2"><Label>นามสกุล</Label><Input name="lastName" defaultValue={employee.lastName} required={section === "personal"} /></div>
                    </div>
                    <div className="grid gap-4 sm:grid-cols-3">
                      <div className="space-y-2"><Label>ชื่อเล่น</Label><Input name="nickname" defaultValue={employee.nickname ?? ""} /></div>
                      <div className="space-y-2"><Label>วันเกิด</Label><DatePicker name="dateOfBirth" defaultValue={employee.dateOfBirth} /></div>
                      <div className="space-y-2"><Label>สัญชาติ</Label><Input name="nationality" defaultValue={employee.nationality ?? ""} /></div>
                    </div>
                    <div className="grid gap-4 sm:grid-cols-2">
                      <div className="space-y-2"><Label>อีเมลส่วนตัว</Label><Input name="email" type="email" defaultValue={employee.email ?? ""} /></div>
                      <div className="space-y-2"><Label>เบอร์โทรศัพท์</Label><Input name="phone" type="tel" inputMode="numeric" defaultValue={employee.phone ?? ""} required={section === "personal"} /></div>
                    </div>
                  </fieldset>

                  <fieldset
                    hidden={section !== "address"}
                    className="animate-in fade-in slide-in-from-right-1 space-y-4 duration-150"
                  >
                    <div className="grid gap-4 sm:grid-cols-3">
                      <div className="space-y-2"><Label>บ้านเลขที่</Label><Input name="addressHouseNumber" defaultValue={employee.addressHouseNumber ?? ""} /></div>
                      <div className="space-y-2"><Label>ถนน</Label><Input name="addressRoad" defaultValue={employee.addressRoad ?? ""} /></div>
                      <div className="space-y-2"><Label>ซอย</Label><Input name="addressSoi" defaultValue={employee.addressSoi ?? ""} /></div>
                    </div>
                    <ThaiAddressFields
                      addresses={thaiAddresses}
                      initialTambon={employee.addressTambon}
                      initialAmphoe={employee.addressAmphoe}
                      initialProvince={employee.addressProvince}
                      initialPostalCode={employee.addressPostalCode}
                    />
                  </fieldset>

                  <fieldset
                    hidden={section !== "identity"}
                    className="animate-in fade-in slide-in-from-right-1 space-y-4 duration-150"
                  >
                    <p className="text-xs leading-5 text-muted-foreground">
                      {employee.hasIdentityDocument
                        ? "มีเอกสารบันทึกไว้แล้วและเข้ารหัสไว้ กรอกใหม่เฉพาะเมื่อต้องการเปลี่ยน"
                        : "ยังไม่มีเอกสารบันทึกไว้"}
                    </p>
                    <div className="grid gap-4 sm:grid-cols-2">
                      <div className="space-y-2">
                        <Label>ประเภทเอกสาร</Label>
                        <NativeSelect name="identityDocumentType" defaultValue={employee.identityDocumentType ?? ""}>
                          <NativeSelectOption value="">ไม่ระบุ</NativeSelectOption>
                          <NativeSelectOption value="thai_id">บัตรประชาชน</NativeSelectOption>
                          <NativeSelectOption value="passport">พาสปอร์ต</NativeSelectOption>
                        </NativeSelect>
                      </div>
                      <div className="space-y-2"><Label>เลขเอกสารใหม่</Label><Input name="identityDocumentNumber" autoComplete="off" placeholder="เว้นว่างเพื่อใช้ข้อมูลเดิม" /></div>
                    </div>
                  </fieldset>

                  <fieldset
                    hidden={section !== "emergency"}
                    className="animate-in fade-in slide-in-from-right-1 space-y-4 duration-150"
                  >
                    <div className="grid gap-4 sm:grid-cols-3">
                      <div className="space-y-2"><Label>ชื่อผู้ติดต่อ</Label><Input name="emergencyContactName" defaultValue={employee.emergencyContactName ?? ""} /></div>
                      <div className="space-y-2"><Label>ความสัมพันธ์</Label><Input name="emergencyContactRelationship" defaultValue={employee.emergencyContactRelationship ?? ""} /></div>
                      <div className="space-y-2"><Label>เบอร์โทรศัพท์</Label><Input name="emergencyContactPhone" type="tel" defaultValue={employee.emergencyContactPhone ?? ""} /></div>
                    </div>
                  </fieldset>

                  <fieldset
                    hidden={section !== "employment"}
                    className="animate-in fade-in slide-in-from-right-1 space-y-4 duration-150"
                  >
                    <div className="grid gap-4 sm:grid-cols-2">
                      <DepartmentPositionFields
                        departments={departments}
                        initialDepartmentId={employee.departmentId}
                        initialPositionId={employee.positionId}
                        required={section === "employment"}
                      />
                    </div>
                    <div className="grid gap-4 sm:grid-cols-3">
                      <div className="space-y-2"><Label>วันที่เริ่มงาน</Label><DatePicker name="startDate" defaultValue={employee.startDate} required={section === "employment"} /></div>
                      <div className="space-y-2"><Label>วันสิ้นสุดทดลองงาน</Label><DatePicker name="probationEndDate" defaultValue={employee.probationEndDate} /></div>
                      <div className="space-y-2">
                        <Label>สถานะ</Label>
                        <NativeSelect name="status" defaultValue={employee.status}>
                          {EMPLOYMENT_STATUSES.map((status) => (
                            <NativeSelectOption key={status} value={status}>{statusLabels[status]}</NativeSelectOption>
                          ))}
                        </NativeSelect>
                      </div>
                    </div>
                    <div className="space-y-2"><Label>หมายเหตุสถานะ</Label><Input name="statusReason" defaultValue={employee.statusReason ?? ""} placeholder="ไม่บังคับ" /></div>
                  </fieldset>

                  {updateState.error && (
                    <p role="alert" className="mt-5 rounded-lg bg-destructive/10 px-3 py-2 text-sm text-destructive">
                      {updateState.error}
                    </p>
                  )}
                </div>

                <div className="flex items-center justify-between gap-3 border-t border-primary/15 bg-muted/25 px-5 py-4 sm:px-7">
                  <p className="hidden text-xs text-muted-foreground sm:block">ค่าของหมวดอื่นจะยังคงเดิม</p>
                  <div className="ml-auto flex gap-2">
                    <Button type="button" variant="outline" onClick={() => setOpen(false)}>ยกเลิก</Button>
                    <Button type="submit" disabled={updatePending}>
                      <Save /> {updatePending ? "กำลังบันทึก..." : "บันทึกการเปลี่ยนแปลง"}
                    </Button>
                  </div>
                </div>
              </form>
            {section === "access" && (
              <div className="max-h-[68vh] overflow-y-auto px-5 py-6 sm:px-7">
                <div className="mb-6 flex items-start gap-3 border-b border-primary/10 pb-5">
                  <span className="flex size-9 items-center justify-center rounded-lg bg-primary/10 text-primary"><KeyRound className="size-4" /></span>
                  <div><h3 className="font-semibold">แอป รถ และสลิป</h3><p className="mt-1 text-xs text-muted-foreground">เครื่องมือที่เกี่ยวข้องกับการใช้งานของพนักงาน</p></div>
                </div>

                <section className="border-b border-primary/10 pb-6">
                  <div className="mb-3 flex items-center gap-2"><BriefcaseBusiness className="size-4 text-primary" /><h4 className="text-sm font-semibold">รถที่กำลังใช้อยู่</h4></div>
                  <p className="text-sm text-muted-foreground">
                    {employee.assignedVehicle
                      ? `${employee.assignedVehicle.brand} ${employee.assignedVehicle.model} (${employee.assignedVehicle.licensePlate})`
                      : "ไม่มีรถผูกอยู่"}{" "}
                    — แก้ไขการผูกรถได้จากหน้า “รถบริษัท”
                  </p>
                </section>

                <section className="border-b border-primary/10 py-6">
                  <div className="mb-1 flex items-center gap-2"><KeyRound className="size-4 text-primary" /><h4 className="text-sm font-semibold">การเข้าใช้งานแอป</h4></div>
                  <p className="mb-4 text-xs text-muted-foreground">ชื่อผู้ใช้: {employee.appUsername ?? "ยังไม่ตั้งค่า"} · ต้องเปลี่ยนรหัสผ่านเมื่อเข้าใช้ครั้งแรก</p>
                  <form ref={resetPasswordFormRef} action={resetPasswordAction} className="flex flex-col gap-3 sm:flex-row sm:items-end">
                    <Input type="hidden" name="personId" value={employee.id} />
                    <div className="flex-1 space-y-2"><Label htmlFor={`newAppPassword-${employee.id}`}>รหัสผ่านใหม่</Label><Input id={`newAppPassword-${employee.id}`} name="newAppPassword" type="password" autoComplete="new-password" minLength={6} maxLength={72} required /></div>
                    <Button type="submit" variant="outline" disabled={resetPasswordPending}>{resetPasswordPending ? "กำลังตั้งรหัสผ่าน..." : "รีเซ็ตรหัสผ่าน"}</Button>
                  </form>
                </section>

                <section className="pt-6">
                  <div className="mb-1 flex items-center gap-2"><ReceiptText className="size-4 text-primary" /><h4 className="text-sm font-semibold">สลิปเงินเดือน</h4></div>
                  <p className="mb-4 text-xs text-muted-foreground">รองรับ PDF และรูปภาพ JPG/PNG แทนที่ไฟล์เดิมเมื่อเลือกเดือนซ้ำ — การส่งทาง LINE ทำที่เมนู &quot;สลิปเงินเดือน&quot;</p>
                  <form ref={payslipFormRef} action={payslipAction} className="grid gap-3 sm:grid-cols-[160px_minmax(0,1fr)_auto] sm:items-end">
                    <Input type="hidden" name="personId" value={employee.id} />
                    <div className="space-y-2"><Label htmlFor={`payslipPayPeriod-${employee.id}`}>เดือน</Label><Input id={`payslipPayPeriod-${employee.id}`} name="payPeriod" type="month" required /></div>
                    <div className="space-y-2"><Label htmlFor={`payslipFile-${employee.id}`}>ไฟล์ PDF หรือรูปภาพ</Label><Input id={`payslipFile-${employee.id}`} name="file" type="file" accept="application/pdf,image/jpeg,image/png" required /></div>
                    <Button type="submit" variant="outline" disabled={payslipPending}>{payslipPending ? "กำลังอัปโหลด..." : "อัปโหลด"}</Button>
                  </form>
                </section>
              </div>
            )}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
