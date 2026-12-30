"use client";

import { useActionState } from "react";
import { loginAction, type LoginFormState } from "./actions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { PasswordInput } from "@/components/password-input";

const initialState: LoginFormState = {};

export function LoginForm({ next }: { next: string | null }) {
  const [state, action, pending] = useActionState(loginAction, initialState);

  return (
    <form action={action} className="flex w-full max-w-sm flex-col gap-4">
      {next && <input type="hidden" name="next" value={next} />}
      <div className="flex flex-col gap-1">
        <Label htmlFor="username">
          ชื่อผู้ใช้
        </Label>
        <Input
          id="username"
          name="username"
          type="text"
          autoComplete="username"
          required
          className="h-12 bg-white shadow-sm dark:bg-slate-900"
        />
      </div>

      <div className="flex flex-col gap-1">
        <Label htmlFor="password">
          รหัสผ่าน
        </Label>
        <PasswordInput
          id="password"
          name="password"
          autoComplete="current-password"
          required
          className="h-12 bg-white shadow-sm dark:bg-slate-900"
        />
      </div>

      {state.error && (
        <p role="alert" className="text-sm text-red-600 dark:text-red-400">
          {state.error}
        </p>
      )}

      <Button
        type="submit"
        disabled={pending}
        size="lg"
        className="mt-2 h-12 w-full shadow-sm"
      >
        {pending ? "กำลังเข้าสู่ระบบ..." : "เข้าสู่ระบบ"}
      </Button>
    </form>
  );
}
