"use client";

import { startTransition, useActionState, useEffect, useState } from "react";
import { Plus, X } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { cn } from "cn";
import { setDepotKeepersAction, type FuelActionState } from "../actions";

interface Person {
  id: string;
  name: string;
}

interface Keeper extends Person {
  /** false when no longer a probation/active employee. */
  isCurrent: boolean;
}

export function DepotKeepersCard({
  depot,
  keepers,
  candidates,
  canEdit,
}: {
  depot: { id: string; name: string; fuelTypeName: string; isActive: boolean };
  keepers: Keeper[];
  candidates: Person[];
  canEdit: boolean;
}) {
  const [state, action, pending] = useActionState<FuelActionState, FormData>(setDepotKeepersAction, {});
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (state.notice) {
      toast.success(state.notice);
      queueMicrotask(() => setOpen(false));
    } else if (state.error) toast.error(state.error);
  }, [state]);

  const save = (personIds: string[]) => {
    const formData = new FormData();
    formData.set("depotId", depot.id);
    personIds.forEach((id) => formData.append("personIds", id));
    startTransition(() => action(formData));
  };

  const keeperIds = new Set(keepers.map((k) => k.id));
  const addable = candidates.filter((c) => !keeperIds.has(c.id));

  return (
    <li className="flex flex-col gap-3 rounded-lg border bg-card p-4">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="truncate font-medium">{depot.name}</p>
          <p className="text-xs text-muted-foreground">
            {depot.fuelTypeName} · {keepers.length} คน
          </p>
        </div>
        {!depot.isActive && <Badge variant="outline">ปิดใช้งาน</Badge>}
      </div>

      <div className="flex flex-wrap gap-1.5">
        {keepers.map((k) => (
          <span
            key={k.id}
            className={cn(
              "inline-flex items-center gap-1 rounded-full bg-secondary py-1 pl-3 text-sm",
              canEdit ? "pr-1" : "pr-3",
              !k.isCurrent && "text-muted-foreground"
            )}
            title={k.isCurrent ? undefined : "ไม่ใช่พนักงานปัจจุบัน"}
          >
            {k.name}
            {canEdit && (
              <button
                type="button"
                disabled={pending}
                aria-label={`นำ ${k.name} ออกจาก ${depot.name}`}
                onClick={() => save(keepers.filter((x) => x.id !== k.id).map((x) => x.id))}
                className="grid size-5 place-items-center rounded-full hover:bg-background"
              >
                <X className="size-3" />
              </button>
            )}
          </span>
        ))}
        {keepers.length === 0 && <p className="text-sm text-muted-foreground">ยังไม่มีผู้จัดการ</p>}
      </div>

      {canEdit && (
        <Dialog open={open} onOpenChange={setOpen}>
          <DialogTrigger render={<Button size="sm" variant="outline" className="self-start"><Plus /> เพิ่มพนักงาน</Button>} />
          <DialogContent className="sm:max-w-md">
            <DialogHeader>
              <DialogTitle>เพิ่มผู้จัดการ {depot.name}</DialogTitle>
            </DialogHeader>
            <AddKeepersForm
              key={[...keeperIds].join(",")}
              addable={addable}
              pending={pending}
              onSubmit={(ids) => save([...keepers.map((k) => k.id), ...ids])}
            />
          </DialogContent>
        </Dialog>
      )}
    </li>
  );
}

function AddKeepersForm({ addable, pending, onSubmit }: { addable: Person[]; pending: boolean; onSubmit: (ids: string[]) => void }) {
  const [query, setQuery] = useState("");
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const q = query.trim().toLowerCase();
  const visible = q ? addable.filter((c) => c.name.toLowerCase().includes(q)) : addable;
  const toggle = (id: string) =>
    setPicked((prev) => {
      const next = new Set(prev);
      if (!next.delete(id)) next.add(id);
      return next;
    });

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        onSubmit([...picked]);
      }}
      className="flex flex-col gap-3"
    >
      <Input type="search" placeholder="ค้นหาชื่อพนักงาน" aria-label="ค้นหาพนักงาน" value={query} onChange={(e) => setQuery(e.target.value)} />
      <div className="flex max-h-64 flex-col overflow-y-auto rounded-md border">
        {visible.map((c) => (
          <label
            key={c.id}
            className={cn("flex cursor-pointer items-center gap-2 px-3 py-2 text-sm hover:bg-muted", picked.has(c.id) && "bg-primary/10 text-primary")}
          >
            <input type="checkbox" checked={picked.has(c.id)} onChange={() => toggle(c.id)} className="accent-primary" />
            {c.name}
          </label>
        ))}
        {visible.length === 0 && (
          <p className="p-3 text-sm text-muted-foreground">{addable.length === 0 ? "ไม่มีพนักงานที่เพิ่มได้แล้ว" : "ไม่พบชื่อที่ค้นหา"}</p>
        )}
      </div>
      <Button type="submit" disabled={pending || picked.size === 0} className="self-start">
        {pending ? "กำลังบันทึก..." : `เพิ่ม ${picked.size} คน`}
      </Button>
    </form>
  );
}
