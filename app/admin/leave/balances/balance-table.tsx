"use client";

import { startTransition, useActionState, useEffect, useState } from "react";
import { toast } from "sonner";
import type { EmployeeYearBalances, YearBalance } from "@/lib/leave-balances";
import { asOfForYear, serviceYears } from "@/lib/leave-quota";
import type { AdminLeaveType } from "@/lib/leave-types";
import { adjustBalanceAction, type BalanceActionState } from "./actions";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

const initialState: BalanceActionState = {};

function emptyBalance(leaveTypeId: string): YearBalance {
  return { leaveTypeId, entitledDays: 0, carriedDays: 0, adjustedDays: 0, usedDays: 0, remainingDays: 0, note: null };
}

function total(balance: YearBalance) {
  return balance.entitledDays + balance.carriedDays + balance.adjustedDays;
}

export function BalanceTable({
  year,
  today,
  employees,
  types,
  canUpdate,
}: {
  year: number;
  today: string;
  employees: EmployeeYearBalances[];
  types: AdminLeaveType[];
  canUpdate: boolean;
}) {
  const [search, setSearch] = useState("");
  const [department, setDepartment] = useState("");
  const [openId, setOpenId] = useState<string | null>(null);

  const departments = [...new Set(employees.map((e) => e.departmentName).filter((d): d is string => Boolean(d)))].sort(
    (a, b) => a.localeCompare(b, "th")
  );
  const term = search.trim().toLowerCase();
  const shown = employees.filter(
    (e) => (!term || e.personName.toLowerCase().includes(term)) && (!department || e.departmentName === department)
  );
  const selected = employees.find((e) => e.personId === openId);
  const service = (startDate: string) => `${serviceYears(startDate, asOfForYear(year, today))} ปี`;

  return (
    <section className="admin-panel flex flex-col gap-3 p-4">
      <div className="flex flex-wrap gap-2">
        <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="ค้นหาชื่อพนักงาน" aria-label="ค้นหาชื่อพนักงาน" className="max-w-xs" />
        <NativeSelect value={department} onChange={(e) => setDepartment(e.target.value)} aria-label="แผนก" className="max-w-xs">
          <NativeSelectOption value="">ทุกแผนก</NativeSelectOption>
          {departments.map((d) => (
            <NativeSelectOption key={d} value={d}>{d}</NativeSelectOption>
          ))}
        </NativeSelect>
      </div>

      {shown.length === 0 ? (
        <p className="admin-empty">ไม่พบพนักงาน</p>
      ) : (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>พนักงาน</TableHead>
              <TableHead>อายุงาน</TableHead>
              {types.map((type) => (
                <TableHead key={type.id} className="text-right">{type.name}</TableHead>
              ))}
            </TableRow>
          </TableHeader>
          <TableBody>
            {shown.map((employee) => (
              <TableRow key={employee.personId}>
                <TableCell>
                  <button type="button" onClick={() => setOpenId(employee.personId)} className="font-medium hover:underline">
                    {employee.personName}
                  </button>
                  <p className="text-xs text-muted-foreground">{employee.departmentName ?? employee.position ?? "—"}</p>
                </TableCell>
                <TableCell className="whitespace-nowrap">{service(employee.startDate)}</TableCell>
                {types.map((type) => {
                  const balance = employee.balances.find((b) => b.leaveTypeId === type.id) ?? emptyBalance(type.id);
                  return (
                    <TableCell key={type.id} className="whitespace-nowrap text-right tabular-nums">
                      {balance.remainingDays} / {total(balance)}
                    </TableCell>
                  );
                })}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}

      <Dialog open={Boolean(selected)} onOpenChange={(open) => !open && setOpenId(null)}>
        <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-lg">
          {selected && (
            <>
              <DialogHeader>
                <DialogTitle>{selected.personName}</DialogTitle>
                <DialogDescription>
                  โควตาปี {year} · เริ่มงาน {selected.startDate} · อายุงาน {service(selected.startDate)}
                </DialogDescription>
              </DialogHeader>
              {types.map((type) => (
                <BalanceDetail
                  key={`${selected.personId}|${type.id}`}
                  personId={selected.personId}
                  year={year}
                  type={type}
                  balance={selected.balances.find((b) => b.leaveTypeId === type.id) ?? emptyBalance(type.id)}
                  canUpdate={canUpdate}
                />
              ))}
            </>
          )}
        </DialogContent>
      </Dialog>
    </section>
  );
}

function BalanceDetail({
  personId,
  year,
  type,
  balance,
  canUpdate,
}: {
  personId: string;
  year: number;
  type: AdminLeaveType;
  balance: YearBalance;
  canUpdate: boolean;
}) {
  const [state, action, pending] = useActionState(adjustBalanceAction, initialState);

  useEffect(() => {
    if (state.notice) toast.success(state.notice);
    else if (state.error) toast.error(state.error);
  }, [state]);

  return (
    <div className="flex flex-col gap-2 rounded-lg border p-3">
      <div className="flex items-baseline justify-between gap-2">
        <p className="font-medium">{type.name}</p>
        <p className="text-sm">คงเหลือ <span className="font-semibold tabular-nums">{balance.remainingDays}</span> วัน</p>
      </div>
      <p className="text-xs text-muted-foreground">
        สิทธิ์ {balance.entitledDays} + ยกมา {balance.carriedDays} + ปรับ {balance.adjustedDays} − ใช้ไป {balance.usedDays}
      </p>
      {canUpdate && (
        <AdjustForm
          key={`${balance.adjustedDays}|${balance.note}`}
          personId={personId}
          year={year}
          balance={balance}
          action={action}
          pending={pending}
        />
      )}
    </div>
  );
}

function AdjustForm({
  personId,
  year,
  balance,
  action,
  pending,
}: {
  personId: string;
  year: number;
  balance: YearBalance;
  action: (formData: FormData) => void;
  pending: boolean;
}) {
  const [days, setDays] = useState(String(balance.adjustedDays));
  const parsed = days.trim() === "" ? NaN : Number(days);
  const preview = Math.max(0, balance.entitledDays + balance.carriedDays + parsed - balance.usedDays);

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        const formData = new FormData(event.currentTarget);
        startTransition(() => action(formData));
      }}
      className="flex flex-wrap items-end gap-2"
    >
      <input type="hidden" name="personId" value={personId} />
      <input type="hidden" name="leaveTypeId" value={balance.leaveTypeId} />
      <input type="hidden" name="year" value={year} />
      <label className="flex w-36 flex-col gap-1 text-xs font-medium">
        ยอดปรับรวมของปีนี้
        <Input name="adjustedDays" type="number" min={-366} max={366} step={0.5} required value={days} onChange={(e) => setDays(e.target.value)} />
      </label>
      <label className="flex min-w-40 flex-1 flex-col gap-1 text-xs font-medium">
        เหตุผล
        <Input name="note" required maxLength={200} defaultValue={balance.note ?? ""} />
      </label>
      <Button type="submit" size="sm" variant="outline" disabled={pending}>{pending ? "กำลังบันทึก..." : "ปรับ"}</Button>
      {Number.isFinite(preview) && preview !== balance.remainingDays && (
        <p className="w-full text-xs text-muted-foreground">หลังบันทึกจะคงเหลือ {preview} วัน</p>
      )}
    </form>
  );
}
