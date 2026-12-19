"use client";

import { useState } from "react";
import { ExternalLink } from "lucide-react";
import type { Worksite } from "@/lib/worksites";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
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

// Scrolls only the list box, never the page (on mobile the map sits above it).
function reveal(item: HTMLLIElement | null) {
  if (!item) return;
  const list = item.parentElement!;
  const top = item.offsetTop - list.offsetTop;
  if (top < list.scrollTop || top + item.offsetHeight > list.scrollTop + list.clientHeight) {
    list.scrollTop = top;
  }
}

export function WorksiteList({
  worksites,
  selectedId,
  canUpdate,
  canDelete,
  retiring,
  onSelect,
  onEdit,
  onRetire,
}: {
  worksites: Worksite[];
  selectedId: string | null;
  canUpdate: boolean;
  canDelete: boolean;
  retiring: boolean;
  onSelect: (id: string) => void;
  onEdit: (worksite: Worksite) => void;
  onRetire: (id: string) => void;
}) {
  const [query, setQuery] = useState("");
  const needle = query.trim().toLowerCase();
  const shown = worksites.filter((w) => w.name.toLowerCase().includes(needle));

  if (worksites.length === 0) return <p className="admin-empty">ยังไม่มีไซต์งาน</p>;

  return (
    <div className="admin-panel flex flex-col lg:h-[34rem]">
      <div className="border-b p-3">
        <Input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="ค้นหาชื่อไซต์"
          aria-label="ค้นหาชื่อไซต์"
        />
      </div>
      {shown.length === 0 && <p className="p-4 text-sm text-muted-foreground">ไม่พบไซต์ที่ค้นหา</p>}
      <ul className="flex-1 divide-y overflow-y-auto">
        {shown.map((worksite) => {
          const selected = worksite.id === selectedId;
          return (
            <li key={worksite.id} ref={selected ? reveal : undefined} className={selected ? "bg-primary/5" : undefined}>
              <button
                type="button"
                aria-pressed={selected}
                onClick={() => onSelect(worksite.id)}
                className="w-full px-4 py-3 text-left focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary"
              >
                <span className="block font-medium">{worksite.name}</span>
                <span className="block text-xs text-muted-foreground">
                  รัศมี {worksite.radiusMeters} ม. · {worksite.enforceRadius ? "บังคับรัศมี" : "ไม่บังคับ"}
                </span>
              </button>
              {selected && (
                <div className="flex flex-wrap gap-2 px-4 pb-3">
                  {canUpdate && (
                    <Button type="button" size="sm" variant="outline" onClick={() => onEdit(worksite)}>
                      แก้ไข
                    </Button>
                  )}
                  <Button
                    size="sm"
                    variant="outline"
                    nativeButton={false}
                    render={<a href={worksite.googleMapsUrl} target="_blank" rel="noopener noreferrer" />}
                  >
                    <ExternalLink /> Google Maps
                  </Button>
                  {canDelete && (
                    <AlertDialog>
                      <AlertDialogTrigger render={<Button type="button" size="sm" variant="destructive" />}>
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
                          <Button type="button" variant="destructive" disabled={retiring} onClick={() => onRetire(worksite.id)}>
                            {retiring ? "กำลังปิดใช้งาน..." : "ยืนยันปิดใช้งาน"}
                          </Button>
                        </AlertDialogFooter>
                      </AlertDialogContent>
                    </AlertDialog>
                  )}
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
