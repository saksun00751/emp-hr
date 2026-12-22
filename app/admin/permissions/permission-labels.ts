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
  "repairs",
  "expenses",
  "supplies",
  "attendance_corrections",
  "audit_logs",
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
    description: "คลัง ชนิดน้ำมัน และการรับน้ำมันเข้าคลัง",
  },
  fuel_records: {
    label: "จ่ายน้ำมันเข้ารถ",
    description: "บันทึกการจ่ายน้ำมันเข้ารถและประวัติรายคัน",
  },
  leave: {
    label: "การลางาน",
    description: "ประเภทการลา โควตาคงเหลือ และการอนุมัติคำขอลา",
  },
  repairs: {
    label: "แจ้งซ่อม",
    description: "ประเภทการซ่อม และการอนุมัติค่าซ่อมที่พนักงานขอจากแอป",
  },
  expenses: {
    label: "เบิกค่าใช้จ่าย",
    description: "หมวดค่าใช้จ่าย และการอนุมัติรายการเบิกที่พนักงานส่งจากแอป",
  },
  supplies: {
    label: "เบิกของ",
    description: "ดูคำขอ คลัง และการตั้งค่า · สร้าง: เพิ่มรายการของ รับของเข้าคลัง · แก้ไข: อนุมัติหรือปฏิเสธ เบิกให้พนักงาน ปรับยอดสต็อก แก้ไขรายการ · ลบ: ลบรายการที่ยังไม่มีประวัติ",
  },
  attendance_corrections: {
    label: "ขอลงเวลาย้อนหลัง",
    description: "ดูคำขอลงเวลางานย้อนหลังจากแอป และเลือกเวลาเข้า-เลิกงานเมื่ออนุมัติ",
  },
  audit_logs: {
    label: "Log ประวัติการแก้ไข",
    description: "เห็นเมนู Log และดูประวัติการแก้ไขคลังน้ำมัน (ต้องมีสิทธิ์อ่านคลังน้ำมันด้วยจึงเห็นรายการ)",
  },
};

export const ACTION_LABELS: Record<Action, string> = {
  create: "สร้าง",
  read: "ดู",
  update: "แก้ไข",
  delete: "ลบ",
};
