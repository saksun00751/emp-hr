"use client";

import { useActionState, useEffect } from "react";
import { Trash2, UserRound } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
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
import type { Department } from "@/lib/departments";
import type { Employee, EmploymentStatus } from "@/lib/employees";
import type { ThaiProvince } from "@/lib/thai-addresses";
import {
  deleteEmployeeAction,
  type EmployeesActionState,
} from "./actions";
import { EditEmployeeDialog } from "./edit-employee-dialog";
import { ViewEmployeeDialog } from "./view-employee-dialog";

const initialState: EmployeesActionState = {};

/** A directory row; editing is delegated to the grouped edit dialog. */
export function EmployeeRow({
  employee,
  departments,
  canUpdate,
  canDelete,
  statusLabels,
  thaiAddresses,
}: {
  employee: Employee;
  departments: Department[];
  canUpdate: boolean;
  canDelete: boolean;
  statusLabels: Record<EmploymentStatus, string>;
  thaiAddresses: ThaiProvince[];
}) {
  const [deleteState, deleteAction, deletePending] = useActionState(
    deleteEmployeeAction,
    initialState
  );

  useEffect(() => {
    if (deleteState.notice) toast.success(deleteState.notice);
    else if (deleteState.error) toast.error(deleteState.error);
  }, [deleteState.notice, deleteState.error]);

  return (
    <li className="group grid gap-3 px-4 py-4 transition hover:bg-secondary/35 sm:px-5 md:grid-cols-[0.75fr_1.35fr_1.2fr_1fr_1fr_0.8fr_7rem] md:items-center">
      <div className="text-xs font-medium text-muted-foreground">
        <span className="mr-2 text-xs font-semibold uppercase md:hidden">ID</span>
        {employee.employeeCode}
      </div>
      <div className="flex items-center gap-3">
        {employee.avatarUrl ? (
          // Plain <img>: Next's image optimizer can't cache per-request signed URLs.
          // eslint-disable-next-line @next/next/no-img-element
          <img src={employee.avatarUrl} alt="" className="size-10 shrink-0 rounded-full object-cover" loading="lazy" />
        ) : (
          <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-muted text-muted-foreground">
            <UserRound className="size-5" aria-hidden />
          </span>
        )}
        <span className="font-medium text-slate-800 dark:text-slate-100">
          {employee.name}
        </span>
      </div>
      <div className="text-xs text-slate-500">
        <span className="mr-2 text-xs font-semibold uppercase text-muted-foreground md:hidden">เบอร์โทรศัพท์</span>
        {employee.phone ?? "ไม่มีเบอร์โทรศัพท์"}
      </div>
      <div className="text-sm text-slate-600 dark:text-slate-300">
        <span className="mr-2 text-xs font-semibold uppercase text-muted-foreground md:hidden">แผนก</span>
        {employee.departmentName ?? "ไม่มีแผนก"}
      </div>
      <div className="text-sm text-slate-600 dark:text-slate-300">
        <span className="mr-2 text-xs font-semibold uppercase text-muted-foreground md:hidden">ตำแหน่ง</span>
        {employee.position}
      </div>
      <div className="text-xs text-slate-500">
        <span className="mr-2 text-xs font-semibold uppercase text-muted-foreground md:hidden">สถานะ</span>
        {statusLabels[employee.status]}
      </div>

      <div className="flex gap-2 md:justify-end">
        <ViewEmployeeDialog employee={employee} statusLabels={statusLabels} />

        {canUpdate && (
          <EditEmployeeDialog
            employee={employee}
            departments={departments}
            statusLabels={statusLabels}
            thaiAddresses={thaiAddresses}
          />
        )}

        {canDelete && (
          <AlertDialog>
            <AlertDialogTrigger
              render={<Button type="button" variant="destructive" size="icon" aria-label={`ลบ ${employee.name}`} title="ลบ" />}
            >
              <Trash2 />
            </AlertDialogTrigger>
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle>ลบข้อมูล {employee.name}?</AlertDialogTitle>
                <AlertDialogDescription>
                  ข้อมูลพนักงานและข้อมูลการจ้างงานที่เกี่ยวข้องจะถูกลบ การดำเนินการนี้ไม่สามารถย้อนกลับได้
                </AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel>ยกเลิก</AlertDialogCancel>
                <form action={deleteAction}>
                  <Input type="hidden" name="personId" value={employee.id} />
                  <Input type="hidden" name="employmentId" value={employee.employmentId} />
                  <Button
                    type="submit"
                    disabled={deletePending}
                    variant="destructive"
                    className="w-full"
                  >
                    {deletePending ? "กำลังลบ..." : "ยืนยันการลบ"}
                  </Button>
                </form>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
        )}
      </div>
    </li>
  );
}
