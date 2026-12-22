"use client";

import { startTransition, useActionState, useEffect, useRef } from "react";
import { Download, Trash2 } from "lucide-react";
import { toast } from "sonner";
import type { AdminHoliday } from "@/lib/holidays";
import {
  addHolidayAction,
  importHolidaysAction,
  removeHolidayAction,
  setHolidayActiveAction,
  type HolidayActionState,
} from "./actions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";

const initialState: HolidayActionState = {};

const formatDate = (date: string) =>
  new Intl.DateTimeFormat("th-TH", { weekday: "short", day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }).format(
    new Date(`${date}T00:00:00Z`)
  );

export function HolidayList({ year, holidays, canUpdate }: { year: number; holidays: AdminHoliday[]; canUpdate: boolean }) {
  const formRef = useRef<HTMLFormElement>(null);
  const [addState, addAction, adding] = useActionState(addHolidayAction, initialState);
  const [removeState, removeAction, removing] = useActionState(removeHolidayAction, initialState);

  const [toggleState, toggleAction, toggling] = useActionState(setHolidayActiveAction, initialState);
  const [importState, importAction, importing] = useActionState(importHolidaysAction, initialState);
  const activeCount = holidays.filter((holiday) => holiday.isActive).length;

  useEffect(() => {
    if (toggleState.notice) toast.success(toggleState.notice);
    else if (toggleState.error) toast.error(toggleState.error);
  }, [toggleState]);
  useEffect(() => {
    if (importState.notice) toast.success(importState.notice);
    else if (importState.error) toast.error(importState.error);
  }, [importState]);
  useEffect(() => {
    if (addState.notice) {
      toast.success(addState.notice);
      formRef.current?.reset();
    } else if (addState.error) toast.error(addState.error);
  }, [addState]);
  useEffect(() => {
    if (removeState.notice) toast.success(removeState.notice);
    else if (removeState.error) toast.error(removeState.error);
  }, [removeState]);

  return (
    <section className="admin-panel flex flex-col gap-4 p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="font-medium">เปิดเป็นวันหยุด {activeCount} จาก {holidays.length} วัน</p>
          <p className="text-xs text-muted-foreground">
            เฉพาะวันที่เปิดจะไม่หักโควตาลาและแสดงในแอป บางวันมีทั้งวันจริงและวันชดเชย ตรวจก่อนเปิดทั้งสองวัน
          </p>
        </div>
        {canUpdate && (
          <form action={importAction}>
            <input type="hidden" name="year" value={year} />
            <Button type="submit" variant="outline" disabled={importing}>
              <Download />
              {importing ? "กำลังดึง..." : `ดึงวันหยุดปี ${year}`}
            </Button>
          </form>
        )}
      </div>
      {canUpdate && (
        <form
          ref={formRef}
          onSubmit={(event) => {
            // Submitted by hand so a rejected date does not wipe the fields.
            event.preventDefault();
            const formData = new FormData(event.currentTarget);
            startTransition(() => addAction(formData));
          }}
          className="flex flex-wrap items-end gap-2"
        >
          <label className="flex flex-col gap-1 text-sm font-medium">
            วันที่
            <Input name="date" type="date" required />
          </label>
          <label className="flex min-w-48 flex-1 flex-col gap-1 text-sm font-medium">
            ชื่อวันหยุด
            <Input name="name" required maxLength={100} placeholder="เช่น วันขึ้นปีใหม่" />
          </label>
          <Button type="submit" disabled={adding}>{adding ? "กำลังเพิ่ม..." : "เพิ่มวันหยุด"}</Button>
        </form>
      )}

      {holidays.length === 0 ? (
        <p className="admin-empty">ยังไม่มีวันหยุดในปีนี้</p>
      ) : (
        <ul className="divide-y">
          {holidays.map((holiday) => (
            <li key={holiday.date} className="flex items-center gap-3 py-2">
              <Switch
                checked={holiday.isActive}
                disabled={!canUpdate || toggling}
                aria-label={`หยุด ${holiday.name}`}
                onCheckedChange={(checked) => {
                  const formData = new FormData();
                  formData.set("date", holiday.date);
                  formData.set("isActive", String(checked));
                  startTransition(() => toggleAction(formData));
                }}
              />
              <div className={`min-w-0 flex-1 ${holiday.isActive ? "" : "text-muted-foreground"}`}>
                <p className="font-medium">{holiday.name}</p>
                <p className="text-xs text-muted-foreground">
                  {formatDate(holiday.date)}
                  {holiday.isActive ? "" : " · ปิดอยู่"}
                </p>
              </div>
              {canUpdate && (
                <form
                  action={removeAction}
                  onSubmit={(event) => {
                    if (!window.confirm(`ลบวันหยุด ${holiday.name}?`)) event.preventDefault();
                  }}
                >
                  <input type="hidden" name="date" value={holiday.date} />
                  <Button type="submit" variant="ghost" size="icon" disabled={removing} aria-label={`ลบ ${holiday.name}`}>
                    <Trash2 />
                  </Button>
                </form>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
