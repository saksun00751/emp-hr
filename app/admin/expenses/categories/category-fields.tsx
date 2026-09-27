import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

/** Shared fields of the create and edit dialogs. */
export function ExpenseCategoryFields({
  idPrefix,
  defaults,
}: {
  idPrefix: string;
  defaults?: { name: string; sortOrder: number };
}) {
  return (
    <>
      <div className="flex flex-col gap-1">
        <Label htmlFor={`${idPrefix}-name`}>ชื่อหมวดค่าใช้จ่าย</Label>
        <Input id={`${idPrefix}-name`} name="name" defaultValue={defaults?.name} placeholder="เช่น ค่าเดินทาง" maxLength={100} required />
      </div>
      <div className="flex flex-col gap-1">
        <Label htmlFor={`${idPrefix}-sort`}>ลำดับการแสดง{defaults ? "" : " — ไม่บังคับ"}</Label>
        <Input
          id={`${idPrefix}-sort`}
          name="sortOrder"
          type="number"
          min={0}
          max={9999}
          step={1}
          defaultValue={defaults?.sortOrder}
          placeholder={defaults ? undefined : "ว่าง = ต่อท้ายรายการ"}
          className="w-40"
        />
        <p className="text-xs text-muted-foreground">เลขน้อยแสดงก่อนในแอปพนักงาน</p>
      </div>
    </>
  );
}
