"use client";

import { useActionState, useEffect, useRef } from "react";
import { Plus } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  createDepartmentAction,
  createDepartmentPositionAction,
  type DepartmentsActionState,
} from "./actions";

type Action = (state: DepartmentsActionState, formData: FormData) => Promise<DepartmentsActionState>;

function InlineAddForm({
  action,
  departmentId,
  label,
  placeholder,
  size,
}: {
  action: Action;
  departmentId?: string;
  label: string;
  placeholder: string;
  size?: "sm";
}) {
  const formRef = useRef<HTMLFormElement>(null);
  const [state, formAction, pending] = useActionState(action, {} as DepartmentsActionState);

  useEffect(() => {
    if (state.notice) {
      toast.success(state.notice);
      formRef.current?.reset();
    } else if (state.error) {
      toast.error(state.error);
    }
  }, [state]);

  return (
    <form ref={formRef} action={formAction} className="flex gap-2">
      {departmentId && <input type="hidden" name="departmentId" value={departmentId} />}
      <Input
        name="name"
        required
        placeholder={placeholder}
        aria-label={label}
        className={size === "sm" ? "h-8 text-sm" : undefined}
      />
      <Button type="submit" size={size} variant="outline" disabled={pending} aria-label={label}>
        <Plus />
      </Button>
    </form>
  );
}

export function AddDepartmentForm() {
  return <InlineAddForm action={createDepartmentAction} label="เพิ่มแผนก" placeholder="ชื่อแผนก" />;
}

export function AddPositionForm({ departmentId, departmentName }: { departmentId: string; departmentName: string }) {
  return (
    <InlineAddForm
      action={createDepartmentPositionAction}
      departmentId={departmentId}
      label="เพิ่มตำแหน่ง"
      placeholder={`เพิ่มตำแหน่งใน ${departmentName}…`}
    />
  );
}
