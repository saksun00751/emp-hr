export type ResetGroup = "records" | "setup";

export const RESET_TARGETS = [
  { key: "attendance", group: "records", label: "เวลาเข้า-ออกงาน", detail: "บันทึกลงเวลา คำขอลงเวลาย้อนหลัง และรูปถ่าย" },
  { key: "password_resets", group: "records", label: "คำขอรีเซ็ตรหัสผ่าน", detail: "คำขอทั้งหมด" },
  { key: "leave", group: "records", label: "การลา", detail: "คำขอลา ไฟล์แนบ และยอดวันลา" },
  { key: "payslips", group: "records", label: "สลิปเงินเดือน", detail: "สลิปและไฟล์" },
  { key: "fuel_records", group: "records", label: "รายการน้ำมัน", detail: "รับเข้า จ่ายออก โอน และประวัติการแก้ไข" },
  { key: "repairs", group: "records", label: "แจ้งซ่อม", detail: "คำขอและรูป" },
  { key: "supplies", group: "records", label: "เบิกของ", detail: "คำขอเบิกของ รายการของ ประเภท หน่วยนับ และประวัติสต็อกทั้งหมด" },
  { key: "expenses", group: "records", label: "เบิกค่าใช้จ่าย", detail: "คำขอและรูป" },
  { key: "employees", group: "setup", label: "พนักงาน", detail: "พนักงานและรายการทั้งหมดของพนักงาน รวมรายการน้ำมันทั้งหมด" },
  { key: "departments", group: "setup", label: "แผนกและตำแหน่ง", detail: "พนักงานยังอยู่ แต่ช่องแผนกและตำแหน่งจะว่าง" },
  { key: "worksites", group: "setup", label: "ไซต์งาน", detail: "รวมเวลาเข้า-ออกงานและคำขอย้อนหลัง" },
  { key: "vehicles", group: "setup", label: "รถบริษัทและรุ่นรถ", detail: "รวมรายการน้ำมันทั้งหมดและแจ้งซ่อมของรถ" },
  { key: "leave_setup", group: "setup", label: "ประเภทการลาและวันหยุด", detail: "รวมคำขอลาและยอดวันลา" },
  { key: "repair_types", group: "setup", label: "ประเภทการซ่อม", detail: "คืนค่าเริ่มต้น รวมแจ้งซ่อมทั้งหมด" },
  { key: "expense_categories", group: "setup", label: "หมวดค่าใช้จ่าย", detail: "รวมคำขอเบิกค่าใช้จ่ายทั้งหมด" },
  { key: "fuel_setup", group: "setup", label: "คลังและชนิดน้ำมัน", detail: "คืนค่าเริ่มต้น รวมรายการน้ำมันทั้งหมด" },
  { key: "admins", group: "setup", label: "ผู้ดูแลระบบและสิทธิ์", detail: "ลบบัญชี admin และคืนชุดสิทธิ์เริ่มต้น บัญชี owner ยังอยู่" },
  { key: "website", group: "setup", label: "ตั้งค่าเว็บไซต์และเนื้อหาเว็บ", detail: "ชื่อ โลโก้ ธีม และข้อความกลับเป็นค่าเดิม" },
] as const satisfies readonly { key: string; group: ResetGroup; label: string; detail: string }[];

export type ResetTargetKey = (typeof RESET_TARGETS)[number]["key"];

export function getResetTarget(key: string) {
  return RESET_TARGETS.find((target) => target.key === key) ?? null;
}

export const TABLE_LABELS: Record<string, string> = {
  attendance_records: "บันทึกเวลา", attendance_correction_requests: "คำขอลงเวลาย้อนหลัง",
  password_reset_requests: "คำขอรีเซ็ตรหัสผ่าน", leave_requests: "คำขอลา", leave_balances: "ยอดวันลา",
  payslips: "สลิปเงินเดือน", fuel_issues: "รายการจ่ายน้ำมัน", fuel_transfers: "รายการโอนน้ำมัน",
  fuel_receipts: "รายการรับน้ำมัน", fuel_audit_log: "ประวัติแก้ไขน้ำมัน", repair_requests: "ใบแจ้งซ่อม",
  supply_requests: "คำขอเบิกของ",
  supply_request_lines: "รายการในคำขอเบิกของ", supply_movements: "ประวัติสต็อกเบิกของ", supply_items: "รายการของเบิก",
  supply_units: "หน่วยนับของเบิก", supply_categories: "ประเภทของเบิก",
  expense_claims: "คำขอเบิกค่าใช้จ่าย", people: "พนักงาน",
  employments: "ข้อมูลการจ้าง", emergency_contacts: "ผู้ติดต่อฉุกเฉิน", employee_app_sessions: "การเข้าสู่ระบบแอพ",
  line_links: "การผูก LINE", line_login_codes: "รหัสผูก LINE", departments: "แผนก",
  department_positions: "ตำแหน่ง", worksites: "ไซต์งาน", vehicles: "รถ", vehicle_models: "รุ่นรถ",
  vehicle_brands: "ยี่ห้อรถ", vehicle_types: "ประเภทรถ", leave_types: "ประเภทการลา",
  leave_type_tiers: "สิทธิ์ลาตามอายุงาน", holidays: "วันหยุด", repair_types: "ประเภทการซ่อม",
  expense_categories: "หมวดค่าใช้จ่าย", fuel_depots: "คลังน้ำมัน", fuel_types: "ชนิดน้ำมัน",
  profiles: "บัญชีผู้ดูแล", permission_grants: "สิทธิ์ของผู้ดูแล", permission_presets: "ชุดสิทธิ์",
  permission_preset_grants: "รายการในชุดสิทธิ์", telegram_approvers: "ผู้อนุมัติ Telegram",
  telegram_approval_audit: "ประวัติอนุมัติ Telegram", company_settings: "ตั้งค่าเว็บไซต์",
  pages: "หน้าเว็บ", content_blocks: "ข้อความบนเว็บ",
};
