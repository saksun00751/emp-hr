"use client";

import { useActionState, useEffect, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { APP_MENUS } from "@/lib/app-menus";
import { updateAppMenusAction, type UpdateCompanySettingsFormState } from "./actions";

const initialState: UpdateCompanySettingsFormState = {};

/** Company-wide on/off switches for the employee app's menus. */
export function AppMenusForm({ disabled, canUpdate }: { disabled: string[] | null; canUpdate: boolean }) {
  const [enabled, setEnabled] = useState(
    () => new Set<string>(APP_MENUS.map((menu) => menu.key).filter((key) => !disabled?.includes(key)))
  );
  const [state, action, pending] = useActionState(updateAppMenusAction, initialState);

  useEffect(() => {
    if (state.success) toast.success("บันทึกเมนูแอปแล้ว");
    else if (state.error) toast.error(state.error);
  }, [state]);

  return (
    <div className="admin-panel">
      <div className="border-b border-border p-5">
        <h2 className="font-semibold">เมนูแอปพนักงาน</h2>
        <p className="text-sm text-muted-foreground">เมนูที่ปิดจะถูกซ่อนในแอปของพนักงานทุกคน และส่งคำขอใหม่ไม่ได้</p>
      </div>
      {disabled === null ? (
        <p role="alert" className="p-5 text-sm text-red-600 dark:text-red-400">โหลดการตั้งค่าเมนูไม่ได้</p>
      ) : (
        <form action={action} className="p-5">
          <ul className="grid gap-4 sm:grid-cols-2">
            {APP_MENUS.map((menu) => (
              <li key={menu.key} className="flex items-center justify-between gap-4 rounded-lg border border-border p-3">
                <label htmlFor={`menu-${menu.key}`} className="flex flex-col">
                  <span className="text-sm font-medium">{menu.label}</span>
                  {"note" in menu && <span className="text-xs text-muted-foreground">{menu.note}</span>}
                </label>
                <Switch
                  id={`menu-${menu.key}`}
                  disabled={!canUpdate || pending}
                  checked={enabled.has(menu.key)}
                  onCheckedChange={(on) =>
                    setEnabled((current) => {
                      const next = new Set(current);
                      if (on) next.add(menu.key);
                      else next.delete(menu.key);
                      return next;
                    })
                  }
                />
                {enabled.has(menu.key) && <input type="hidden" name="enabled" value={menu.key} />}
              </li>
            ))}
          </ul>
          {canUpdate && (
            <div className="mt-5 flex justify-end">
              <Button type="submit" disabled={pending}>{pending ? "กำลังบันทึก…" : "บันทึกเมนู"}</Button>
            </div>
          )}
        </form>
      )}
    </div>
  );
}
