"use client";

import { Eye } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import type { Employee, EmploymentStatus } from "@/lib/employees";

// Date-only columns: format in UTC so the day never shifts with the viewer's timezone.
const dateFormat = new Intl.DateTimeFormat("th-TH", { timeZone: "UTC", day: "numeric", month: "long", year: "numeric" });

function formatDate(value: string | null) {
  return value ? dateFormat.format(new Date(`${value}T00:00:00Z`)) : null;
}

/** Read-only view of one Employee. The identity document number is encrypted and never shown. */
export function ViewEmployeeDialog({ employee, statusLabels }: {
  employee: Employee;
  statusLabels: Record<EmploymentStatus, string>;
}) {
  const address = [
    employee.addressHouseNumber,
    employee.addressRoad && `ถนน${employee.addressRoad}`,
    employee.addressSoi && `ซอย${employee.addressSoi}`,
    employee.addressTambon && `ตำบล/แขวง ${employee.addressTambon}`,
    employee.addressAmphoe && `อำเภอ/เขต ${employee.addressAmphoe}`,
    employee.addressProvince && `จังหวัด ${employee.addressProvince}`,
    employee.addressPostalCode,
  ].filter(Boolean).join(" ");
  const documentType = employee.identityDocumentType === "thai_id" ? "บัตรประชาชน" : employee.identityDocumentType === "passport" ? "พาสปอร์ต" : null;
  const vehicle = employee.assignedVehicle;

  const sections: Array<{ title: string; fields: Array<[string, string | null]> }> = [
    {
      title: "ข้อมูลส่วนตัว",
      fields: [
        ["ชื่อ-นามสกุล", employee.name],
        ["ชื่อเล่น", employee.nickname],
        ["วันเกิด", formatDate(employee.dateOfBirth)],
        ["สัญชาติ", employee.nationality],
        ["เบอร์โทรศัพท์", employee.phone],
        ["อีเมลส่วนตัว", employee.email],
      ],
    },
    {
      title: "ที่อยู่และเอกสารประจำตัว",
      fields: [
        ["ที่อยู่", address || null],
        ["ประเภทเอกสาร", documentType],
        ["เลขเอกสาร", employee.hasIdentityDocument ? "บันทึกไว้แล้ว (เข้ารหัส)" : null],
      ],
    },
    {
      title: "ผู้ติดต่อฉุกเฉิน",
      fields: [
        ["ชื่อผู้ติดต่อ", employee.emergencyContactName],
        ["ความสัมพันธ์", employee.emergencyContactRelationship],
        ["เบอร์โทรศัพท์", employee.emergencyContactPhone],
      ],
    },
    {
      title: "ข้อมูลการจ้างงาน",
      fields: [
        ["รหัสพนักงาน", employee.employeeCode],
        ["แผนก", employee.departmentName],
        ["ตำแหน่ง", employee.position],
        ["สถานะ", statusLabels[employee.status]],
        ["วันที่เริ่มงาน", formatDate(employee.startDate)],
        ["วันสิ้นสุดทดลองงาน", formatDate(employee.probationEndDate)],
        ["หมายเหตุสถานะ", employee.statusReason],
      ],
    },
    {
      title: "แอปและรถ",
      fields: [
        ["ชื่อผู้ใช้แอป", employee.appUsername],
        ["รถที่กำลังใช้อยู่", vehicle ? `${vehicle.brand} ${vehicle.model} (${vehicle.licensePlate})` : null],
      ],
    },
  ];

  return (
    <Dialog>
      <DialogTrigger render={<Button type="button" variant="outline" size="icon" aria-label={`ดูข้อมูล ${employee.name}`} title="ดูข้อมูล" />}>
        <Eye />
      </DialogTrigger>
      <DialogContent className="max-h-[92vh] grid-rows-[auto_minmax(0,1fr)] gap-0 overflow-hidden p-0 sm:max-w-3xl">
        <DialogHeader className="border-b border-primary/15 px-5 py-5 pr-12 sm:px-7">
          <DialogTitle className="text-xl">ข้อมูลพนักงาน</DialogTitle>
          <DialogDescription>
            {employee.name} · {employee.employeeCode}
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-6 overflow-y-auto px-5 py-6 sm:px-7">
          {sections.map((section) => (
            <section key={section.title} className="border-b border-primary/10 pb-6 last:border-b-0 last:pb-0">
              <h3 className="mb-3 font-semibold">{section.title}</h3>
              <dl className="grid gap-x-6 gap-y-3 sm:grid-cols-2">
                {section.fields.map(([label, value]) => (
                  <div key={label} className="min-w-0">
                    <dt className="text-xs text-muted-foreground">{label}</dt>
                    <dd className="mt-0.5 break-words">{value || "—"}</dd>
                  </div>
                ))}
              </dl>
            </section>
          ))}
        </div>
      </DialogContent>
    </Dialog>
  );
}
