"use client";

import { useActionState } from "react";
import { NewPasswordForm } from "@/components/new-password-form";
import {
  changePasswordAction,
  type ChangePasswordFormState,
} from "./actions";

const initialState: ChangePasswordFormState = {};

export function ChangePasswordForm() {
  const [state, action, pending] = useActionState(
    changePasswordAction,
    initialState
  );

  return (
    <NewPasswordForm
      state={state}
      action={action}
      pending={pending}
      buttonClassName="mt-2 rounded-full bg-foreground px-5 py-2 text-background transition-colors hover:bg-[#383838] disabled:opacity-60 dark:hover:bg-[#ccc]"
    />
  );
}
