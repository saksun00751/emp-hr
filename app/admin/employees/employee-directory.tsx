"use client";

import { useMemo, useState } from "react";
import { Search } from "lucide-react";
import type { Department } from "@/lib/departments";
import type { Employee, EmploymentStatus } from "@/lib/employees";
import type { ThaiProvince } from "@/lib/thai-addresses";
import { Input } from "@/components/ui/input";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { EmployeeRow } from "./employee-row";

export function EmployeeDirectory({ employees, departments, canUpdate, canDelete, statusLabels, thaiAddresses }: {
  employees: Employee[]; departments: Department[]; canUpdate: boolean; canDelete: boolean;
  statusLabels: Record<EmploymentStatus, string>; thaiAddresses: ThaiProvince[];
}) {
  const [query, setQuery] = useState("");
  const [departmentId, setDepartmentId] = useState("");
  const [status, setStatus] = useState("");
  const filtered = useMemo(() => {
    const keyword = query.trim().toLocaleLowerCase("th");
    return employees.filter((employee) => (!keyword || [employee.name, employee.employeeCode, employee.position, employee.phone].some((value) => value?.toLocaleLowerCase("th").includes(keyword))) && (!departmentId || employee.departmentId === departmentId) && (!status || employee.status === status));
  }, [employees, query, departmentId, status]);

  return <div className="space-y-4">
    <div className="grid gap-3 rounded-2xl border border-primary/15 bg-card p-3 sm:grid-cols-[minmax(0,1fr)_220px_180px]">
      <label className="relative"><Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" /><span className="sr-only">ค้นหาพนักงาน</span><Input value={query} onChange={(event)=>setQuery(event.target.value)} placeholder="ค้นหาชื่อ รหัส ตำแหน่ง หรือเบอร์โทร" className="h-11 pl-9" /></label>
      <NativeSelect aria-label="กรองตามแผนก" value={departmentId} onChange={(event)=>setDepartmentId(event.target.value)} className="h-11"><NativeSelectOption value="">ทุกแผนก</NativeSelectOption>{departments.map((department)=><NativeSelectOption key={department.id} value={department.id}>{department.name}</NativeSelectOption>)}</NativeSelect>
      <NativeSelect aria-label="กรองตามสถานะ" value={status} onChange={(event)=>setStatus(event.target.value)} className="h-11"><NativeSelectOption value="">ทุกสถานะ</NativeSelectOption>{Object.entries(statusLabels).map(([value,label])=><NativeSelectOption key={value} value={value}>{label}</NativeSelectOption>)}</NativeSelect>
    </div>
    <p className="text-xs text-muted-foreground">แสดง {filtered.length} จาก {employees.length} คน</p>
    {filtered.length ? <div className="admin-panel"><div className="hidden border-b border-border bg-muted/50 px-5 py-3 text-xs font-semibold uppercase tracking-wider text-muted-foreground md:grid md:grid-cols-[0.75fr_1.35fr_1fr_1fr_0.8fr_1.2fr_7rem]"><span>ID</span><span>พนักงาน</span><span>แผนก</span><span>ตำแหน่ง</span><span>สถานะ</span><span>เบอร์โทรศัพท์</span><span className="text-right">การจัดการ</span></div><ul className="divide-y divide-border">{filtered.map((employee)=><EmployeeRow key={employee.employmentId} employee={employee} departments={departments} canUpdate={canUpdate} canDelete={canDelete} statusLabels={statusLabels} thaiAddresses={thaiAddresses} />)}</ul></div> : <div className="rounded-2xl border border-dashed border-primary/25 bg-card px-5 py-14 text-center"><p className="font-medium">ไม่พบพนักงานที่ตรงกับตัวกรอง</p><p className="mt-1 text-sm text-muted-foreground">ลองเปลี่ยนคำค้นหา แผนก หรือสถานะ</p></div>}
  </div>;
}
