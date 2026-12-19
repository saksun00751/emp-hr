"use client";

import { startTransition, useActionState, useEffect, useState } from "react";
import { Ban, KeyRound, MoreHorizontal, Pencil, Power, Trash2 } from "lucide-react";
import { toast } from "sonner";
import type { AdminAccount } from "@/lib/admins";
import type { PermissionPreset } from "@/lib/permissions";
import { deleteAdminAction, resetAdminPasswordAction, setAdminActiveAction, updateAdminDetailsAction, type AdminsActionState } from "./actions";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { AlertDialog, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogMedia, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { TemporaryPassword } from "./temporary-password";

const initialState: AdminsActionState = {};

export function AdminRow({ admin, presets }: { admin: AdminAccount; presets: PermissionPreset[] }) {
  const [editing, setEditing] = useState(false);
  const [resetOpen, setResetOpen] = useState(false);
  const [activeOpen, setActiveOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [editState, editAction, editPending] = useActionState(updateAdminDetailsAction, initialState);
  const [activeState, activeAction, activePending] = useActionState(setAdminActiveAction, initialState);
  const [deleteState, deleteAction, deletePending] = useActionState(deleteAdminAction, initialState);

  useEffect(() => {
    if (editState.notice) { toast.success(editState.notice); queueMicrotask(() => setEditing(false)); }
    else if (editState.error) toast.error(editState.error);
  }, [editState]);
  useEffect(() => {
    if (activeState.notice) { toast.success(activeState.notice); queueMicrotask(() => setActiveOpen(false)); }
    else if (activeState.error) toast.error(activeState.error);
  }, [activeState]);
  useEffect(() => {
    if (deleteState.error) toast.error(deleteState.error);
  }, [deleteState]);

  const createdDate = new Intl.DateTimeFormat("th-TH", { day: "numeric", month: "short", year: "2-digit", timeZone: "Asia/Bangkok" }).format(new Date(admin.created_at));
  const initials = admin.display_name.slice(0, 2).toUpperCase();

  return (
    <li className="group grid gap-4 px-4 py-4 transition-colors hover:bg-secondary/30 sm:px-5 md:grid-cols-[minmax(220px,1.5fr)_minmax(160px,1fr)_110px_40px] md:items-center">
      <div className="flex min-w-0 items-center gap-3">
        <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-primary/10 text-xs font-bold text-primary">{initials}</span>
        <div className="min-w-0"><p className="truncate font-medium text-foreground">{admin.display_name}</p><p className="truncate text-xs text-muted-foreground">@{admin.username}{admin.contact_phone ? ` · ${admin.contact_phone}` : ""}</p></div>
      </div>
      <div className="flex flex-wrap gap-1.5">
        <Badge className={admin.is_active ? "bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300" : "bg-rose-50 text-rose-700 dark:bg-rose-950/40 dark:text-rose-300"}>{admin.is_active ? "ใช้งานอยู่" : "ปิดใช้งาน"}</Badge>
        {admin.must_change_password && <Badge className="bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300">รอเปลี่ยนรหัสผ่าน</Badge>}
      </div>
      <div className="text-sm text-muted-foreground"><span className="mr-2 text-xs font-semibold uppercase md:hidden">สร้างเมื่อ</span>{createdDate}</div>
      <div className="flex justify-end">
        <DropdownMenu>
          <DropdownMenuTrigger aria-label={`จัดการบัญชี ${admin.username}`} className="inline-flex size-10 items-center justify-center rounded-lg text-muted-foreground transition hover:bg-muted hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50 md:size-8"><MoreHorizontal aria-hidden="true" /></DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-52">
            <DropdownMenuItem onClick={() => setEditing(true)}><Pencil /> แก้ไขข้อมูล</DropdownMenuItem>
            <DropdownMenuItem onClick={() => setResetOpen(true)}><KeyRound /> รีเซ็ตรหัสผ่าน</DropdownMenuItem>
            <DropdownMenuItem onClick={() => setActiveOpen(true)}>{admin.is_active ? <Ban /> : <Power />}{admin.is_active ? "ปิดใช้งานบัญชี" : "เปิดใช้งานบัญชี"}</DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem variant="destructive" onClick={() => setDeleteOpen(true)}><Trash2 /> ลบบัญชีถาวร</DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>

      <Dialog open={editing} onOpenChange={setEditing}>
        <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-lg">
          <DialogHeader><DialogTitle>แก้ไขผู้ดูแลระบบ</DialogTitle><DialogDescription>{admin.username} · ปรับชื่อที่ใช้แสดง เบอร์ติดต่อ และชุดสิทธิ์</DialogDescription></DialogHeader>
          <form
            key={`${admin.display_name}|${admin.contact_phone}|${admin.permission_preset_id}`}
            onSubmit={(event) => {
              // Submitted by hand so React does not reset the fields when saving fails.
              event.preventDefault();
              const formData = new FormData(event.currentTarget);
              startTransition(() => editAction(formData));
            }}
            className="space-y-4"
          >
            <Input type="hidden" name="adminId" value={admin.id} />
            <Input type="hidden" name="currentPresetId" value={admin.permission_preset_id ?? ""} />
            <div className="space-y-1.5"><Label htmlFor={`display-${admin.id}`}>ชื่อที่ใช้แสดง</Label><Input id={`display-${admin.id}`} name="displayName" defaultValue={admin.display_name} required maxLength={100} /><p className="text-xs text-muted-foreground">ใช้แสดงในระบบและไม่กระทบชื่อที่ใช้เข้าสู่ระบบ</p></div>
            <div className="space-y-1.5"><Label htmlFor={`username-${admin.id}`}>ชื่อผู้ใช้</Label><Input id={`username-${admin.id}`} value={admin.username} readOnly disabled /><p className="text-xs text-muted-foreground">ใช้เข้าสู่ระบบ แก้ไขไม่ได้</p></div>
            <div className="space-y-1.5">
              <Label htmlFor={`phone-${admin.id}`}>เบอร์ติดต่อ <span className="font-normal text-muted-foreground">(ไม่บังคับ)</span></Label>
              <Input id={`phone-${admin.id}`} name="contactPhone" type="tel" inputMode="tel" autoComplete="off" pattern="[0-9 \-]+" defaultValue={admin.contact_phone ?? ""} placeholder="เช่น 081-234-5678" />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor={`preset-${admin.id}`}>ชุดสิทธิ์</Label>
              <NativeSelect id={`preset-${admin.id}`} name="presetId" defaultValue={admin.permission_preset_id?.toString() ?? ""} className="h-11 w-full">
                {admin.permission_preset_id === null && <NativeSelectOption value="">ยังไม่กำหนดชุดสิทธิ์</NativeSelectOption>}
                {presets.map((preset) => <NativeSelectOption key={preset.id} value={preset.id.toString()}>{preset.name}</NativeSelectOption>)}
              </NativeSelect>
              <p className="text-xs text-muted-foreground">การเปลี่ยนชุดจะแทนที่สิทธิ์เดิมทั้งหมด</p>
            </div>
            {editState.error && <p role="alert" className="text-sm text-destructive">{editState.error}</p>}
            <div className="flex justify-end gap-2"><Button type="button" variant="outline" onClick={() => setEditing(false)}>ยกเลิก</Button><Button type="submit" disabled={editPending}>{editPending ? "กำลังบันทึก..." : "บันทึกการเปลี่ยนแปลง"}</Button></div>
          </form>
        </DialogContent>
      </Dialog>

      {resetOpen && <ResetAdminDialog admin={admin} onOpenChange={setResetOpen} />}

      <AlertDialog open={activeOpen} onOpenChange={setActiveOpen}><AlertDialogContent><AlertDialogHeader><AlertDialogMedia>{admin.is_active ? <Ban /> : <Power />}</AlertDialogMedia><AlertDialogTitle>{admin.is_active ? "ปิดใช้งาน" : "เปิดใช้งาน"}บัญชี {admin.username}?</AlertDialogTitle><AlertDialogDescription>{admin.is_active ? "บัญชีนี้จะเข้าสู่ระบบไม่ได้จนกว่าจะเปิดใช้งานอีกครั้ง ข้อมูลเดิมจะยังคงอยู่" : "บัญชีนี้จะกลับมาเข้าสู่ระบบและใช้งานสิทธิ์ที่ได้รับได้อีกครั้ง"}</AlertDialogDescription></AlertDialogHeader><AlertDialogFooter><AlertDialogCancel>ยกเลิก</AlertDialogCancel><form action={activeAction}><Input type="hidden" name="adminId" value={admin.id} /><Input type="hidden" name="isActive" value={admin.is_active ? "false" : "true"} /><Button type="submit" className="w-full" variant={admin.is_active ? "destructive" : "default"} disabled={activePending}>{activePending ? "กำลังบันทึก..." : "ยืนยัน"}</Button></form></AlertDialogFooter></AlertDialogContent></AlertDialog>

      <AlertDialog open={deleteOpen} onOpenChange={setDeleteOpen}><AlertDialogContent><AlertDialogHeader><AlertDialogMedia className="bg-destructive/10 text-destructive"><Trash2 /></AlertDialogMedia><AlertDialogTitle>ลบบัญชี {admin.username} ถาวร?</AlertDialogTitle><AlertDialogDescription>บัญชีและข้อมูลการเข้าสู่ระบบจะถูกลบ การดำเนินการนี้ไม่สามารถย้อนกลับได้</AlertDialogDescription></AlertDialogHeader><AlertDialogFooter><AlertDialogCancel>ยกเลิก</AlertDialogCancel><form action={deleteAction}><Input type="hidden" name="adminId" value={admin.id} /><Button type="submit" variant="destructive" className="w-full" disabled={deletePending}>{deletePending ? "กำลังลบ..." : "ยืนยันการลบถาวร"}</Button></form></AlertDialogFooter></AlertDialogContent></AlertDialog>
    </li>
  );
}

function ResetAdminDialog({ admin, onOpenChange }: { admin: AdminAccount; onOpenChange: (open: boolean) => void }) {
  const [state, action, pending] = useActionState(resetAdminPasswordAction, initialState);
  return (
    <AlertDialog open onOpenChange={onOpenChange}>
      {/* minmax(0,1fr) keeps wide content from stretching the grid past the dialog. */}
      <AlertDialogContent className="grid-cols-[minmax(0,1fr)]">
        <AlertDialogHeader><AlertDialogMedia><KeyRound /></AlertDialogMedia><AlertDialogTitle>รีเซ็ตรหัสผ่านของ {admin.username}?</AlertDialogTitle><AlertDialogDescription>รหัสผ่านเดิมจะใช้ไม่ได้ และผู้ดูแลต้องตั้งรหัสผ่านใหม่เมื่อเข้าสู่ระบบครั้งถัดไป</AlertDialogDescription></AlertDialogHeader>
        {state.temporaryPassword ? <div className="space-y-4"><TemporaryPassword value={state.temporaryPassword} /><Button className="w-full" onClick={() => onOpenChange(false)}>เสร็จสิ้น</Button></div> : <AlertDialogFooter><AlertDialogCancel>ยกเลิก</AlertDialogCancel><form action={action}><Input type="hidden" name="adminId" value={admin.id} /><Button type="submit" className="w-full" disabled={pending}>{pending ? "กำลังรีเซ็ต..." : "ยืนยันการรีเซ็ต"}</Button></form></AlertDialogFooter>}
        {state.error && <p role="alert" className="text-sm text-destructive">{state.error}</p>}
      </AlertDialogContent>
    </AlertDialog>
  );
}
