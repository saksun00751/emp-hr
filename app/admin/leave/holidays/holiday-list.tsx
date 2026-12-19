"use client";

import { startTransition, useActionState, useEffect, useRef } from "react";
import { Trash2 } from "lucide-react";
import { toast } from "sonner";
import type { Holiday } from "@/lib/holidays";
import { addHolidayAction, removeHolidayAction, type HolidayActionState } from "./actions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

const initialState: HolidayActionState = {};

const formatDate = (date: string) =>
  new Intl.DateTimeFormat("th-TH", { weekday: "short", day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }).format(
    new Date(`${date}T00:00:00Z`)
  );

export function HolidayList({ holidays, canUpdate }: { holidays: Holiday[]; canUpdate: boolean }) {
  const formRef = useRef<HTMLFormElement>(null);
  const [addState, addAction, adding] = useActionState(addHolidayAction, initialState);
  const [removeState, removeAction, removing] = useActionState(removeHolidayAction, initialState);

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
            <li key={holiday.date} className="flex items-center justify-between gap-3 py-2">
              <div>
                <p className="font-medium">{holiday.name}</p>
                <p className="text-xs text-muted-foreground">{formatDate(holiday.date)}</p>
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
