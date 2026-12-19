"use client";

import { useActionState, useEffect, useRef, useState } from "react";
import type { CatalogItem, CatalogKind } from "@/lib/vehicle-catalog";
import {
  createCatalogItemAction,
  renameCatalogItemAction,
  setCatalogItemActiveAction,
  type CatalogActionState,
} from "./actions";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { Plus } from "lucide-react";
import { toast } from "sonner";

const initialState: CatalogActionState = {};

function useToast(state: CatalogActionState, onSuccess?: () => void) {
  useEffect(() => {
    if (state.notice) {
      toast.success(state.notice);
      if (onSuccess) queueMicrotask(onSuccess);
    } else if (state.error) {
      toast.error(state.error);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state]);
}

export function CatalogSection({
  kind,
  title,
  items,
  brands = [],
  canCreate,
  canUpdate,
}: {
  kind: CatalogKind;
  title: string;
  items: CatalogItem[];
  /** Needed for models: the brand picker and the brand label on each row. */
  brands?: CatalogItem[];
  canCreate: boolean;
  canUpdate: boolean;
}) {
  const formRef = useRef<HTMLFormElement>(null);
  const [state, action, pending] = useActionState(createCatalogItemAction, initialState);
  useToast(state, () => formRef.current?.reset());

  return (
    <section className="admin-panel flex flex-col gap-4 p-4">
      <h2 className="text-lg font-semibold">{title}</h2>

      {canCreate && (
        <form ref={formRef} action={action} className="flex flex-wrap items-end gap-2">
          <input type="hidden" name="kind" value={kind} />
          {kind === "model" && (
            <NativeSelect name="brandId" required defaultValue="" aria-label="ยี่ห้อ" className="max-w-xs">
              <NativeSelectOption value="" disabled>
                เลือกยี่ห้อ
              </NativeSelectOption>
              {brands
                .filter((b) => b.isActive)
                .map((b) => (
                  <NativeSelectOption key={b.id} value={b.id}>
                    {b.name}
                  </NativeSelectOption>
                ))}
            </NativeSelect>
          )}
          <Input name="name" required placeholder={`ชื่อ${title}`} aria-label={`ชื่อ${title}`} className="max-w-xs" />
          <Button type="submit" disabled={pending}>
            <Plus /> {pending ? "กำลังเพิ่ม..." : "เพิ่ม"}
          </Button>
        </form>
      )}

      {canCreate && kind === "model" && !brands.some((b) => b.isActive) && (
        <p className="text-sm text-muted-foreground">ยังไม่มียี่ห้อ กรุณาเพิ่มยี่ห้อก่อน</p>
      )}

      {items.length === 0 ? (
        <p className="text-sm text-muted-foreground">ยังไม่มีรายการ</p>
      ) : (
        <ul className="flex flex-col gap-2">
          {items.map((item) => (
            <CatalogRow
              key={item.id}
              kind={kind}
              item={item}
              brandName={kind === "model" ? brands.find((b) => b.id === item.brandId)?.name : undefined}
              canUpdate={canUpdate}
            />
          ))}
        </ul>
      )}
    </section>
  );
}

function CatalogRow({
  kind,
  item,
  brandName,
  canUpdate,
}: {
  kind: CatalogKind;
  item: CatalogItem;
  brandName?: string;
  canUpdate: boolean;
}) {
  const [editing, setEditing] = useState(false);
  const [renameState, renameAction, renamePending] = useActionState(renameCatalogItemAction, initialState);
  const [activeState, activeAction, activePending] = useActionState(setCatalogItemActiveAction, initialState);
  useToast(renameState, () => setEditing(false));
  useToast(activeState);

  return (
    <li className="flex flex-wrap items-center justify-between gap-2 border-b pb-2 last:border-b-0">
      {editing ? (
        <form action={renameAction} className="flex flex-1 flex-wrap items-center gap-2">
          <input type="hidden" name="kind" value={kind} />
          <input type="hidden" name="id" value={item.id} />
          <Input key={item.name} name="name" defaultValue={item.name} required aria-label="ชื่อใหม่" className="max-w-xs" />
          <Button type="submit" size="sm" disabled={renamePending}>
            {renamePending ? "กำลังบันทึก..." : "บันทึก"}
          </Button>
          <Button type="button" size="sm" variant="outline" onClick={() => setEditing(false)}>
            ยกเลิก
          </Button>
        </form>
      ) : (
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-medium">{item.name}</span>
          {brandName && <span className="text-sm text-muted-foreground">({brandName})</span>}
          {item.isActive ? <Badge variant="secondary">เปิดใช้งาน</Badge> : <Badge variant="outline">ปิดใช้งาน</Badge>}
        </div>
      )}

      {canUpdate && !editing && (
        <div className="flex gap-2">
          <Button type="button" size="sm" variant="outline" onClick={() => setEditing(true)}>
            แก้ไขชื่อ
          </Button>
          <form action={activeAction}>
            <input type="hidden" name="kind" value={kind} />
            <input type="hidden" name="id" value={item.id} />
            <input type="hidden" name="active" value={item.isActive ? "no" : "yes"} />
            <Button type="submit" size="sm" variant="outline" disabled={activePending}>
              {item.isActive ? "ปิดใช้งาน" : "เปิดใช้งาน"}
            </Button>
          </form>
        </div>
      )}
    </li>
  );
}
