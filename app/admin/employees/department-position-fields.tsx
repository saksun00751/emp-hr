"use client";

import { useState } from "react";
import type { Department } from "@/lib/departments";
import { Label } from "@/components/ui/label";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";

export function DepartmentPositionFields({ departments, initialDepartmentId = "", initialPositionId = "", required = true }: {
  departments: Department[];
  initialDepartmentId?: string | null;
  initialPositionId?: string | null;
  required?: boolean;
}) {
  const [departmentId, setDepartmentId] = useState(initialDepartmentId ?? "");
  const positions = departments.find((department) => department.id === departmentId)?.positions ?? [];
  return (
    <>
      <div className="flex flex-col gap-1">
        <Label>แผนก</Label>
        <NativeSelect name="departmentId" value={departmentId} onChange={(event) => setDepartmentId(event.target.value)} required={required}>
          <NativeSelectOption value="">เลือกแผนก</NativeSelectOption>
          {departments.map((department) => <NativeSelectOption key={department.id} value={department.id}>{department.name}</NativeSelectOption>)}
        </NativeSelect>
      </div>
      <div className="flex flex-col gap-1">
        <Label>ตำแหน่ง</Label>
        <NativeSelect key={departmentId} name="positionId" defaultValue={departmentId === initialDepartmentId ? initialPositionId ?? "" : ""} disabled={!departmentId} required={required}>
          <NativeSelectOption value="">{departmentId ? "เลือกตำแหน่ง" : "เลือกแผนกก่อน"}</NativeSelectOption>
          {positions.map((position) => <NativeSelectOption key={position.id} value={position.id}>{position.name}</NativeSelectOption>)}
        </NativeSelect>
        {departmentId && positions.length === 0 && <p className="text-xs text-amber-600">แผนกนี้ยังไม่มีตำแหน่ง กรุณาเพิ่มในหน้าแผนก</p>}
      </div>
    </>
  );
}
