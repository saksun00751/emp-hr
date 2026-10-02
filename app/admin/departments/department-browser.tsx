"use client";

import { useState } from "react";
import { Search, Users } from "lucide-react";
import { Input } from "@/components/ui/input";
import type { Department } from "@/lib/departments";
import { AddDepartmentForm, AddPositionForm } from "./inline-add-forms";
import { DeleteDepartmentForm } from "./delete-department-form";
import { DeletePositionForm } from "./delete-position-form";

export function DepartmentBrowser({
  departments,
  canCreate,
  canDelete,
}: {
  departments: Department[];
  canCreate: boolean;
  canDelete: boolean;
}) {
  const [query, setQuery] = useState("");
  const [selectedId, setSelectedId] = useState(departments[0]?.id);
  const filtered = departments.filter((d) => d.name.toLowerCase().includes(query.toLowerCase()));
  const selected = departments.find((d) => d.id === selectedId) ?? departments[0];

  return (
    <div className="grid gap-4 lg:grid-cols-[320px_1fr]">
      <aside className="admin-panel flex flex-col">
        <div className="space-y-3 border-b p-3">
          <div className="relative">
            <Search className="absolute left-2.5 top-2.5 size-4 text-muted-foreground" />
            <Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="ค้นหาแผนก" className="pl-8" />
          </div>
          {canCreate && <AddDepartmentForm />}
        </div>
        <ul className="max-h-[60vh] overflow-y-auto p-2">
          {filtered.map((department) => {
            const active = selected?.id === department.id;
            return (
              <li key={department.id}>
                <button
                  type="button"
                  onClick={() => setSelectedId(department.id)}
                  className={`flex w-full items-center justify-between gap-2 rounded-lg px-3 py-2.5 text-left text-sm transition ${active ? "bg-primary text-primary-foreground" : "hover:bg-muted"}`}
                >
                  <span className="min-w-0 break-words font-medium">{department.name}</span>
                  <span className={`rounded-full px-2 py-0.5 text-xs ${active ? "bg-white/20" : "bg-muted text-muted-foreground"}`}>
                    {department.positions.length}
                  </span>
                </button>
              </li>
            );
          })}
          {filtered.length === 0 && <li className="p-4 text-center text-sm text-muted-foreground">ไม่พบแผนก</li>}
        </ul>
      </aside>

      <section className="admin-panel p-5">
        {selected ? (
          <div className="flex flex-col gap-5">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="text-xl font-semibold">{selected.name}</h2>
                <p className="mt-1 flex items-center gap-1 text-sm text-muted-foreground">
                  <Users className="size-4" /> {selected.positions.length} ตำแหน่ง
                </p>
              </div>
              {canDelete && <DeleteDepartmentForm departmentId={selected.id} departmentName={selected.name} />}
            </div>
            {canCreate && <AddPositionForm departmentId={selected.id} departmentName={selected.name} />}
            <ul className="divide-y rounded-xl border">
              {selected.positions.map((position) => (
                <li key={position.id} className="flex items-center justify-between gap-2 px-4 py-2.5 text-sm">
                  <span className="min-w-0 break-words">{position.name}</span>
                  {canDelete && <DeletePositionForm positionId={position.id} positionName={position.name} />}
                </li>
              ))}
              {selected.positions.length === 0 && (
                <li className="px-4 py-8 text-center text-sm text-muted-foreground">ยังไม่มีตำแหน่ง</li>
              )}
            </ul>
          </div>
        ) : (
          <p className="text-sm text-muted-foreground">ยังไม่มีแผนก</p>
        )}
      </section>
    </div>
  );
}
