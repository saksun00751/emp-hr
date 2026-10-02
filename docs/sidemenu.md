# รายการ Side Menu

เรียงตามลำดับที่แสดงในเมนูด้านข้างของระบบหลังบ้าน โดยรวมทุกเมนูที่มีในโค้ดปัจจุบัน

1. แดชบอร์ด — `/admin`
2. บุคลากร
    - พนักงาน — `/admin/employees`
    - แผนก — `/admin/departments`
11. ไซต์งาน — `/admin/worksites`
3. เวลาเข้า-ออกงาน — `/admin/attendance`
4. สลิปเงินเดือน — `/admin/payslips`
5. คำขอ
    - คำขอรีเซ็ตรหัสผ่าน — `/admin/password-resets`
    - ขอลงเวลาย้อนหลัง — `/admin/attendance-corrections`
6. การลา
    - การลางาน — `/admin/leave`
    - ประเภทการลา — `/admin/leave/types`
ึ7. ทรัพสินบริษัท
    - รถบริษัท — `/admin/vehicles`
12. คลังน้ำมัน
    - ภาพรวม `/admin/fuel`
    - ประวัติรายคัน `/admin/fuel/vehicles`
    - รายงานรายเดือน `/admin/fuel/reports`
    - ตั้งค่า `/admin/fuel/settings`


13. การซ่อม
    - แจ้งซ่อม — `/admin/repairs`
    - ประเภทการซ่อม — `/admin/repairs/types`

15. เบิกของ — `/admin/supplies`

16. ค่าใช้จ่าย
    - เบิกค่าใช้จ่าย — `/admin/expenses`
    - หมวดค่าใช้จ่าย — `/admin/expenses/categories`
18. รายงาน (เมนูที่ขยายเพื่อแสดงรายการย่อย)
    1. พนักงาน — `/admin/reports/employees`
    2. เวลาเข้า-ออกงาน — `/admin/reports/attendance`
    3. การลางาน — `/admin/reports/leave`
    4. แผนก — `/admin/reports/departments`
    5. รถบริษัท — `/admin/reports/vehicles`
    6. ไซต์งาน — `/admin/reports/worksites`
    7. แจ้งซ่อม — `/admin/reports/repairs`
    8. เบิกค่าใช้จ่าย — `/admin/reports/expenses`
    9. คลังน้ำมัน — `/admin/fuel/reports`
20. ผู้ดูแลระบบและสิทธิ์
    - ผู้ดูแลระบบ — `/admin/admins`
    - สิทธิ์การเข้าถึง — `/admin/permissions`
19. ตั้งค่าเว็บไซต์ — `/admin/settings`

## หมายเหตุ

- มีเมนูระดับหลัก 22 รายการ และเมนูย่อยในรายงาน 9 รายการ
- รายการที่แสดงจริงขึ้นอยู่กับสิทธิ์การอ่านของผู้ใช้ โดยแดชบอร์ดและโปรไฟล์แสดงให้ผู้ใช้ที่เข้าระบบหลังบ้านได้ทุกคน
- ผู้ดูแลระบบและสิทธิ์การเข้าถึงแสดงเฉพาะเจ้าของระบบ (`owner`)
- เมนูรายงานแสดงเมื่อผู้ใช้มีสิทธิ์เข้าถึงรายงานอย่างน้อยหนึ่งรายการ
- เมนูบนมือถือใช้รายการเดียวกับเมนูด้านข้าง

แหล่งอ้างอิง: `app/admin/layout.tsx`, `lib/report-catalog.ts` และ `components/admin-sidebar-nav.tsx`
