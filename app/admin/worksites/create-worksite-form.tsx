"use client";

import { useActionState, useEffect, useRef, useState } from "react";
import { createWorksiteAction, type WorksitesActionState } from "./actions";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Plus } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { MIN_RADIUS_METERS, MAX_RADIUS_METERS } from "@/lib/worksites";
import { toast } from "sonner";

const initialState: WorksitesActionState = {};

export function CreateWorksiteForm() {
  const [open, setOpen] = useState(false);
  const formRef = useRef<HTMLFormElement>(null);
  const [state, action, pending] = useActionState(createWorksiteAction, initialState);

  useEffect(() => {
    if (state.notice) {
      toast.success(state.notice);
      formRef.current?.reset();
      queueMicrotask(() => setOpen(false));
    } else if (state.error) {
      toast.error(state.error);
    }
  }, [state.notice, state.error]);

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger
        render={
          <Button>
            <Plus /> เพิ่มไซต์งาน
          </Button>
        }
      />
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>เพิ่มไซต์งาน</DialogTitle>
        </DialogHeader>
        <form ref={formRef} action={action} className="flex flex-col gap-3">
          <div className="flex flex-col gap-1">
            <Label htmlFor="name">ชื่อไซต์งาน</Label>
            <Input id="name" name="name" required />
          </div>
          <div className="flex flex-col gap-1">
            <Label htmlFor="googleMapsUrl">URL แผนที่ Google Maps</Label>
            <Input
              id="googleMapsUrl"
              name="googleMapsUrl"
              placeholder="https://www.google.com/maps/@13.7563,100.5018,15z"
              required
            />
            <p className="text-xs text-muted-foreground">
              วาง URL ที่มีพิกัดในรูปแบบ @ละติจูด,ลองจิจูด เท่านั้น
            </p>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="flex flex-col gap-1">
              <Label htmlFor="radiusMeters">รัศมี (เมตร)</Label>
              <Input
                id="radiusMeters"
                name="radiusMeters"
                type="number"
                min={MIN_RADIUS_METERS}
                max={MAX_RADIUS_METERS}
                defaultValue={100}
                required
              />
            </div>
            <div className="flex flex-col gap-1">
              <Label htmlFor="enforceRadius">บังคับให้อยู่ในรัศมี</Label>
              <NativeSelect id="enforceRadius" name="enforceRadius" defaultValue="yes">
                <NativeSelectOption value="yes">บังคับ</NativeSelectOption>
                <NativeSelectOption value="no">ไม่บังคับ</NativeSelectOption>
              </NativeSelect>
            </div>
          </div>
          {state.error && (
            <p role="alert" className="text-sm text-red-600 dark:text-red-400">
              {state.error}
            </p>
          )}
          <Button type="submit" disabled={pending} className="self-start">
            {pending ? "กำลังเพิ่ม..." : "เพิ่มไซต์งาน"}
          </Button>
        </form>
      </DialogContent>
    </Dialog>
  );
}
