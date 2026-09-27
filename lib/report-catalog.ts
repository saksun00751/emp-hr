import type { Resource } from "./permissions";

export type ReportSlug =
  | "employees"
  | "attendance"
  | "leave"
  | "departments"
  | "vehicles"
  | "worksites"
  | "repairs"
  | "expenses";

export interface ReportDefinition {
  slug: ReportSlug;
  label: string;
  description: string;
  sourceHref: string;
  sourceLabel: string;
  resource: Resource;
  includes: string[];
}

export const REPORT_DEFINITIONS: readonly ReportDefinition[] = [
  {
    slug: "employees",
    label: "พนักงาน",
    description: "จำนวนพนักงาน สถานะการจ้าง และช่วงทดลองงาน",
    sourceHref: "/admin/employees",
    sourceLabel: "เปิดข้อมูลพนักงาน",
    resource: "employees",
    includes: ["พนักงานที่ปฏิบัติงาน", "พนักงานทดลองงาน", "สถานะและข้อมูลการจ้าง"],
  },
  {
    slug: "attendance",
    label: "เวลาเข้า-ออกงาน",
    description: "สรุปการลงเวลา ชั่วโมงทำงาน และรายการนอกรัศมี",
    sourceHref: "/admin/attendance",
    sourceLabel: "เปิดข้อมูลเวลาเข้า-ออกงาน",
    resource: "employees",
    includes: ["จำนวนพนักงานที่ลงเวลา", "ชั่วโมงทำงาน", "รายการที่อยู่นอกรัศมี"],
  },
  {
    slug: "leave",
    label: "การลางาน",
    description: "คำขอลา สถานะอนุมัติ และการใช้สิทธิ์ลา",
    sourceHref: "/admin/leave",
    sourceLabel: "เปิดข้อมูลการลา",
    resource: "leave",
    includes: ["คำขอลาตามช่วงเวลา", "สถานะการอนุมัติ", "ประเภทและจำนวนวันลา"],
  },
  {
    slug: "departments",
    label: "แผนก",
    description: "โครงสร้างแผนก ตำแหน่ง และจำนวนพนักงาน",
    sourceHref: "/admin/departments",
    sourceLabel: "เปิดข้อมูลแผนก",
    resource: "departments",
    includes: ["จำนวนแผนก", "ตำแหน่งในแต่ละแผนก", "การกระจายกำลังคน"],
  },
  {
    slug: "vehicles",
    label: "รถบริษัท",
    description: "รถที่ใช้งาน การผูกพนักงาน และเอกสารใกล้หมดอายุ",
    sourceHref: "/admin/vehicles",
    sourceLabel: "เปิดข้อมูลรถบริษัท",
    resource: "vehicles",
    includes: ["รถที่เปิดใช้งาน", "รถที่ยังไม่ผูกพนักงาน", "ภาษีและประกันใกล้หมดอายุ"],
  },
  {
    slug: "worksites",
    label: "ไซต์งาน",
    description: "ไซต์ที่ใช้งานและการตั้งค่ารัศมีลงเวลา",
    sourceHref: "/admin/worksites",
    sourceLabel: "เปิดข้อมูลไซต์งาน",
    resource: "worksites",
    includes: ["ไซต์ที่เปิดใช้งาน", "ไซต์ที่บังคับรัศมี", "ขนาดรัศมีของแต่ละพื้นที่"],
  },
  {
    slug: "repairs",
    label: "แจ้งซ่อม",
    description: "จำนวนรายการ สถานะ และค่าใช้จ่ายการซ่อม",
    sourceHref: "/admin/repairs?status=all",
    sourceLabel: "เปิดรายการแจ้งซ่อมทั้งหมด",
    resource: "repairs",
    includes: ["รายการแจ้งซ่อมทั้งหมด", "สถานะการอนุมัติ", "มูลค่าค่าใช้จ่ายการซ่อม"],
  },
  {
    slug: "expenses",
    label: "เบิกค่าใช้จ่าย",
    description: "ยอดเบิก หมวดค่าใช้จ่าย และสถานะอนุมัติ",
    sourceHref: "/admin/expenses?status=all",
    sourceLabel: "เปิดรายการเบิกทั้งหมด",
    resource: "expenses",
    includes: ["ยอดเบิกตามช่วงเวลา", "รายการแยกตามหมวด", "สถานะการอนุมัติ"],
  },
] as const;

export function getReportDefinition(slug: string) {
  return REPORT_DEFINITIONS.find((report) => report.slug === slug) ?? null;
}
