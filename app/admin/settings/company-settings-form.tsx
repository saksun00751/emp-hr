"use client";

import { useActionState, useEffect, useState } from "react";
import type { CompanySettings } from "@/lib/company-settings";
import {
  updateCompanySettingsAction,
  type UpdateCompanySettingsFormState,
} from "./actions";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Pencil } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { SiteLogo } from "@/components/site-logo";
import { SITE_THEME_PRESETS } from "@/lib/site-theme";
import { toast } from "sonner";

const initialState: UpdateCompanySettingsFormState = {};

/**
 * Edit modal for the Company Settings singleton, shown only when the
 * caller holds `company_settings:update` (see page.tsx) -- an Admin with
 * only `read` never renders this component at all, per the ticket's
 * "read-only view with no save controls" acceptance criterion.
 */
export function CompanySettingsForm({
  settings,
}: {
  settings: CompanySettings;
}) {
  const [open, setOpen] = useState(false);
  const [themePreset, setThemePreset] = useState(settings.theme_preset);
  const [state, action, pending] = useActionState(
    updateCompanySettingsAction,
    initialState
  );

  useEffect(() => {
    if (state.success) {
      toast.success("บันทึกการตั้งค่าเว็บไซต์แล้ว");
      queueMicrotask(() => setOpen(false));
    } else if (state.error) {
      toast.error(state.error);
    }
  }, [state.success, state.error]);

  return (
    <Dialog open={open} onOpenChange={(nextOpen) => { setOpen(nextOpen); if (nextOpen) setThemePreset(settings.theme_preset); }}>
      <DialogTrigger
        render={
          <Button variant="outline">
            <Pencil /> แก้ไข
          </Button>
        }
      />
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>แก้ไขตั้งค่าเว็บไซต์</DialogTitle>
        </DialogHeader>
        <form key={`${settings.company_name}|${settings.site_title}`} action={action} className="grid w-full gap-5 sm:grid-cols-2">
          <div className="flex flex-col gap-1">
            <Label htmlFor="companyName" className="text-sm font-medium">
              ชื่อเว็บไซต์
            </Label>
            <Input
              id="companyName"
              name="companyName"
              type="text"
              required
              defaultValue={settings.company_name}
            />
          </div>

          <div className="flex flex-col gap-1">
            <Label htmlFor="siteTitle">Title เว็บไซต์</Label>
            <Input
              id="siteTitle"
              name="siteTitle"
              required
              defaultValue={settings.site_title}
              placeholder="ชื่อที่แสดงบนแท็บเบราว์เซอร์"
            />
          </div>

          <div className="flex flex-col gap-2 sm:col-span-2">
            <Label htmlFor="logo">โลโก้เว็บไซต์</Label>
            <div className="flex items-center gap-4 rounded-xl border bg-muted/40 p-3">
              <SiteLogo logoUrl={settings.logo_url} name={settings.company_name} size={52} />
              <div className="min-w-0 flex-1">
                <Input id="logo" name="logo" type="file" accept="image/png,image/jpeg,image/webp,image/svg+xml" />
                <p className="mt-1 text-xs text-muted-foreground">PNG, JPG, WEBP หรือ SVG ขนาดไม่เกิน 2 MB</p>
              </div>
            </div>
          </div>

          <fieldset className="sm:col-span-2">
            <legend className="mb-2 text-sm font-medium">ธีมสี</legend>
            <div className="grid gap-2 sm:grid-cols-5">
              {SITE_THEME_PRESETS.map((preset) => (
                <Label key={preset.id} htmlFor={`theme-${preset.id}`} className="cursor-pointer">
                  <Input id={`theme-${preset.id}`} className="sr-only" type="radio" name="themePreset" value={preset.id} checked={themePreset === preset.id} onChange={() => setThemePreset(preset.id)} />
                  <span className={`flex min-h-24 w-full flex-col gap-2 rounded-xl border p-3 transition hover:border-primary/50 ${themePreset === preset.id ? "border-primary ring-2 ring-primary/20" : "border-border"}`}>
                    <span className="flex gap-1">
                      <span className="size-5 rounded-full" style={{ backgroundColor: preset.primary }} />
                      <span className="size-5 rounded-full border" style={{ backgroundColor: preset.secondary }} />
                    </span>
                    <span className="text-xs font-medium">{preset.name}</span>
                  </span>
                </Label>
              ))}
            </div>
          </fieldset>

          {state.error && (
            <p role="alert" className="text-sm text-red-600 dark:text-red-400 sm:col-span-2">
              {state.error}
            </p>
          )}

          <Button type="submit" disabled={pending} className="mt-2 self-start sm:col-span-2">
            {pending ? "กำลังบันทึก..." : "บันทึกการเปลี่ยนแปลง"}
          </Button>
        </form>
      </DialogContent>
    </Dialog>
  );
}
