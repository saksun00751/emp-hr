"use client";

import { useActionState, useEffect, useState } from "react";
import type { Worksite } from "@/lib/worksites";
import { MIN_RADIUS_METERS, MAX_RADIUS_METERS } from "@/lib/worksites";
import {
  retireWorksiteAction,
  updateWorksiteAction,
  type WorksitesActionState,
} from "./actions";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { toast } from "sonner";

const initialState: WorksitesActionState = {};

export function WorksiteRow({
  worksite,
  canUpdate,
  canDelete,
}: {
  worksite: Worksite;
  canUpdate: boolean;
  canDelete: boolean;
}) {
  const [editing, setEditing] = useState(false);
  const [updateState, updateAction, updatePending] = useActionState(updateWorksiteAction, initialState);
  const [retireState, retireAction, retirePending] = useActionState(retireWorksiteAction, initialState);

  useEffect(() => {
    if (updateState.notice) {
      toast.success(updateState.notice);
      queueMicrotask(() => setEditing(false));
    } else if (updateState.error) {
      toast.error(updateState.error);
    }
  }, [updateState.notice, updateState.error]);

  useEffect(() => {
    if (retireState.notice) toast.success(retireState.notice);
    else if (retireState.error) toast.error(retireState.error);
  }, [retireState.notice, retireState.error]);

  return (
    <li className="admin-panel flex flex-col gap-3 p-4">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="font-semibold text-slate-800 dark:text-slate-100">{worksite.name}</p>
          <p className="text-sm text-slate-600 dark:text-slate-300">
            {worksite.latitude.toFixed(6)}, {worksite.longitude.toFixed(6)}
          </p>
          <p className="text-xs text-muted-foreground">
            รัศมี {worksite.radiusMeters} ม. — {worksite.enforceRadius ? "บังคับ" : "ไม่บังคับ"}
          </p>
        </div>
        <div className="flex gap-2">
          <Button
            variant="outline"
            size="sm"
            nativeButton={false}
            render={<a href={worksite.googleMapsUrl} target="_blank" rel="noopener noreferrer" />}
          >
            ดูแผนที่
          </Button>
          {canUpdate && (
            <Dialog open={editing} onOpenChange={setEditing}>
              <DialogTrigger render={<Button type="button" variant="outline" size="sm" />}>แก้ไข</DialogTrigger>
              <DialogContent className="sm:max-w-lg">
                <DialogHeader>
                  <DialogTitle>แก้ไขไซต์งาน</DialogTitle>
                </DialogHeader>
                <form key={JSON.stringify(worksite)} action={updateAction} className="flex flex-col gap-3">
                  <Input type="hidden" name="worksiteId" value={worksite.id} />
                  <div className="flex flex-col gap-1">
                    <Label>ชื่อไซต์งาน</Label>
                    <Input name="name" defaultValue={worksite.name} required />
                  </div>
                  <div className="flex flex-col gap-1">
                    <Label>URL แผนที่ Google Maps</Label>
                    <Input name="googleMapsUrl" defaultValue={worksite.googleMapsUrl} required />
                  </div>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <div className="flex flex-col gap-1">
                      <Label>รัศมี (เมตร)</Label>
                      <Input
                        name="radiusMeters"
                        type="number"
                        min={MIN_RADIUS_METERS}
                        max={MAX_RADIUS_METERS}
                        defaultValue={worksite.radiusMeters}
                        required
                      />
                    </div>
                    <div className="flex flex-col gap-1">
                      <Label>บังคับให้อยู่ในรัศมี</Label>
                      <NativeSelect name="enforceRadius" defaultValue={worksite.enforceRadius ? "yes" : "no"}>
                        <NativeSelectOption value="yes">บังคับ</NativeSelectOption>
                        <NativeSelectOption value="no">ไม่บังคับ</NativeSelectOption>
                      </NativeSelect>
                    </div>
                  </div>
                  {updateState.error && (
                    <p role="alert" className="text-sm text-red-600 dark:text-red-400">
                      {updateState.error}
                    </p>
                  )}
                  <Button type="submit" disabled={updatePending} className="self-start">
                    {updatePending ? "กำลังบันทึก..." : "บันทึก"}
                  </Button>
                </form>
              </DialogContent>
            </Dialog>
          )}
          {canDelete && (
            <AlertDialog>
              <AlertDialogTrigger render={<Button type="button" variant="destructive" size="sm" />}>
                ปิดใช้งาน
              </AlertDialogTrigger>
              <AlertDialogContent>
                <AlertDialogHeader>
                  <AlertDialogTitle>ปิดใช้งาน {worksite.name}?</AlertDialogTitle>
                  <AlertDialogDescription>
                    ไซต์งานจะไม่แสดงในรายการอีก การดำเนินการนี้ไม่สามารถย้อนกลับได้
                  </AlertDialogDescription>
                </AlertDialogHeader>
                <AlertDialogFooter>
                  <AlertDialogCancel>ยกเลิก</AlertDialogCancel>
                  <form action={retireAction}>
                    <Input type="hidden" name="worksiteId" value={worksite.id} />
                    <Button type="submit" disabled={retirePending} variant="destructive" className="w-full">
                      {retirePending ? "กำลังปิดใช้งาน..." : "ยืนยันปิดใช้งาน"}
                    </Button>
                  </form>
                </AlertDialogFooter>
              </AlertDialogContent>
            </AlertDialog>
          )}
        </div>
      </div>
    </li>
  );
}
