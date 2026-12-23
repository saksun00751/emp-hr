/** Employee app menus HR can switch off. Keys are shared with emp-api and the iOS/Android apps. */
export const APP_MENUS = [
  { key: "attendance_report", label: "รายงานลงเวลา", note: "ปุ่มเข้า-ออกงานยังใช้ได้ตามปกติ" },
  { key: "leave", label: "ลางาน", note: "ซ่อนแท็บการลาด้วย" },
  { key: "repair", label: "แจ้งซ่อม" },
  { key: "expense", label: "เบิกค่าใช้จ่าย" },
  { key: "supplies", label: "เบิกของ" },
  { key: "contact_admin", label: "ติดต่อผู้ดูแล", note: "รวมการขอลงเวลาย้อนหลัง" },
  { key: "vehicle", label: "รถของฉัน" },
  { key: "fuel", label: "เติมน้ำมัน" },
  { key: "fuel_depots", label: "จัดการคลังน้ำมัน", note: "แสดงเฉพาะผู้ดูแลคลัง" },
  { key: "payslips", label: "สลิปเงินเดือน" },
  { key: "holidays", label: "วันหยุดประจำปี" },
] as const;

export type AppMenuKey = (typeof APP_MENUS)[number]["key"];

/** The keys to store as disabled, given the ones left switched on. Unknown keys are dropped. */
export function disabledFrom(enabled: Iterable<string>): AppMenuKey[] {
  const on = new Set(enabled);
  return APP_MENUS.map((menu) => menu.key).filter((key) => !on.has(key));
}
