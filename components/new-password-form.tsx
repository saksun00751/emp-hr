"use client";

import { startTransition, useEffect, useRef, useState } from "react";
import { Check, Circle, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { PasswordInput } from "@/components/password-input";
import { Label } from "@/components/ui/label";
import { checkNewPassword, newPasswordError } from "@/lib/password-rules";

const RULE_STATUS = {
  met: { Icon: Check, color: "text-emerald-700 dark:text-emerald-400", text: "ผ่านแล้ว" },
  failed: { Icon: X, color: "text-red-600 dark:text-red-400", text: "ไม่ผ่าน" },
  waiting: { Icon: Circle, color: "text-muted-foreground", text: "ยังไม่ได้ตรวจ" },
};

export function NewPasswordForm({
  state,
  action,
  pending,
  buttonClassName,
}: {
  state: { error?: string; notice?: string };
  action: (formData: FormData) => void;
  pending: boolean;
  buttonClassName?: string;
}) {
  const formRef = useRef<HTMLFormElement>(null);
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");

  const [attempted, setAttempted] = useState(false);

  // Report the result, and clear the fields after a successful change.
  useEffect(() => {
    if (state.error) toast.error(state.error, { id: "new-password" });
    if (state.notice) {
      toast.success(state.notice, { id: "new-password" });
      formRef.current?.reset();
    }
  }, [state]);

  return (
    // noValidate: the browser's own messages follow its language, not Thai.
    <form
      ref={formRef}
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        const invalid = newPasswordError(password, confirmPassword);
        setAttempted(true);
        if (invalid) {
          toast.error(invalid, { id: "new-password" });
          return;
        }
        const formData = new FormData(event.currentTarget);
        startTransition(() => action(formData));
      }}
      onReset={() => {
        setPassword("");
        setConfirmPassword("");
        setAttempted(false);
      }}
      className="flex flex-col gap-4"
    >
      <div className="flex flex-col gap-1">
        <Label htmlFor="password" className="text-sm font-medium">รหัสผ่านใหม่</Label>
        <PasswordInput
          id="password"
          name="password"
          autoComplete="new-password"
          aria-describedby="password-rules"
          onChange={(event) => setPassword(event.target.value)}
        />
      </div>
      <div className="flex flex-col gap-1">
        <Label htmlFor="confirmPassword" className="text-sm font-medium">ยืนยันรหัสผ่านใหม่</Label>
        <PasswordInput
          id="confirmPassword"
          name="confirmPassword"
          autoComplete="new-password"
          aria-describedby="password-rules"
          onChange={(event) => setConfirmPassword(event.target.value)}
        />
      </div>

      <div id="password-rules" className="rounded-lg bg-muted/50 px-3 py-2 text-xs">
        <p className="font-medium">เงื่อนไขรหัสผ่าน</p>
        <ul className="mt-1 space-y-1">
          {checkNewPassword(password, confirmPassword).map((rule, index, rules) => {
            // Nothing turns red before the field it judges has been typed in, or a submit.
            // The last rule (both fields match) judges the confirmation field.
            const typed = index === rules.length - 1 ? confirmPassword !== "" : password !== "";
            const status = rule.met && password !== "" ? "met" : typed || attempted ? "failed" : "waiting";
            const { Icon, color, text } = RULE_STATUS[status];
            return (
              <li key={rule.label} className={`flex items-center gap-2 ${color}`}>
                <Icon className="size-3.5 shrink-0" aria-hidden="true" />
                {rule.label}
                <span className="sr-only">{text}</span>
              </li>
            );
          })}
        </ul>
        <p className="mt-1 text-muted-foreground">ต้องไม่ซ้ำกับรหัสผ่านปัจจุบัน</p>
      </div>

      <Button type="submit" disabled={pending} className={buttonClassName}>
        {pending ? "กำลังบันทึก..." : "ตั้งรหัสผ่านใหม่"}
      </Button>
    </form>
  );
}
