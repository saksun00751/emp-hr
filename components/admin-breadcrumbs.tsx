"use client";

import Link from "next/link";
import { Fragment } from "react";
import { usePathname } from "next/navigation";
import { Breadcrumb, BreadcrumbItem, BreadcrumbLink, BreadcrumbList, BreadcrumbPage, BreadcrumbSeparator } from "@/components/ui/breadcrumb";

const LABELS: Record<string, string> = {
  admin: "แดชบอร์ด", reset: "ล้างข้อมูล", employees: "พนักงาน", departments: "แผนก", admins: "ผู้ดูแลระบบ",
  permissions: "สิทธิ์การเข้าถึง", presets: "ชุดสิทธิ์", settings: "ตั้งค่าเว็บไซต์", profile: "โปรไฟล์", "website-content": "เนื้อหาเว็บไซต์",
  reports: "รายงาน", attendance: "เวลาเข้า-ออกงาน", leave: "การลางาน", vehicles: "รถบริษัท", worksites: "ไซต์งาน", repairs: "แจ้งซ่อม", expenses: "เบิกค่าใช้จ่าย", fuel: "คลังน้ำมัน", logs: "Log", balances: "โควตาพนักงาน", types: "ประเภท", holidays: "วันหยุด",
};

export function AdminBreadcrumbs() {
  const segments = usePathname().split("/").filter(Boolean);
  if (segments.length <= 1) return null;
  return (
    <Breadcrumb className="w-full px-4 pt-4 sm:px-6 lg:px-8">
      <BreadcrumbList>
        <BreadcrumbItem><BreadcrumbLink render={<Link href="/admin" />}>แดชบอร์ด</BreadcrumbLink></BreadcrumbItem>
        {segments.slice(1).map((segment, index, visible) => {
          const last = index === visible.length - 1;
          const href = `/${segments.slice(0, index + 2).join("/")}`;
          const dynamicDetail = /^[0-9a-f-]{36}$/i.test(segment) || (segments[index] === "presets" && /^\d+$/.test(segment));
          const label = LABELS[segment] ?? (dynamicDetail ? "รายละเอียดสิทธิ์" : segment);
          return <Fragment key={href}><BreadcrumbSeparator /><BreadcrumbItem>{last ? <BreadcrumbPage>{label}</BreadcrumbPage> : <BreadcrumbLink render={<Link href={href} />}>{label}</BreadcrumbLink>}</BreadcrumbItem></Fragment>;
        })}
      </BreadcrumbList>
    </Breadcrumb>
  );
}
