import type { Action, Resource } from "@/lib/permissions";

export const ACTIVE_RESOURCES = [
  "employees",
  "departments",
  "vehicles",
  "company_settings",
  "worksites",
  "fuel_stock",
  "fuel_records",
  "leave",
] as const satisfies readonly Resource[];

export const RESOURCE_DETAILS: Record<
  (typeof ACTIVE_RESOURCES)[number],
  { label: string; description: string }
> = {
  employees: {
    label: "ข้อมูลพนักงาน",
    description: "ข้อมูลบุคคล การจ้างงาน และข้อมูลติดต่อ",
  },
  departments: {
    label: "แผนกและตำแหน่ง",
    description: "โครงสร้างองค์กร แผนก และตำแหน่งงาน",
  },
  vehicles: {
    label: "รถบริษัท",
    description: "ข้อมูลรถ สถานะ และการมอบหมายผู้ใช้งาน",
  },
  company_settings: {
    label: "ตั้งค่าเว็บไซต์",
    description: "ชื่อเว็บไซต์ โลโก้ และรูปแบบการแสดงผล",
  },
  worksites: {
    label: "ไซต์งาน",
    description: "จุดเช็กอิน พิกัด และรัศมีพื้นที่ทำงาน",
  },
  fuel_stock: {
    label: "คลังน้ำมัน",
    description: "จุดสต็อก รับเข้า โอน และปรับยอดน้ำมัน",
  },
  fuel_records: {
    label: "รายการเติมน้ำมัน",
    description: "ประวัติการเติม หลักฐาน และคำขอแก้ไข",
  },
  leave: {
    label: "การลางาน",
    description: "ประเภทการลา โควตาคงเหลือ และการอนุมัติคำขอลา",
  },
};

export const ACTION_LABELS: Record<Action, string> = {
  create: "สร้าง",
  read: "ดู",
  update: "แก้ไข",
  delete: "ลบ",
};
