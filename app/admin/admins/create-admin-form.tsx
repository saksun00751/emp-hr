"use client";

import { useActionState } from "react";
import { createAdminAction, type AdminsActionState } from "./actions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

const initialState: AdminsActionState = {};

export function CreateAdminForm() {
  const [state, action, pending] = useActionState(
    createAdminAction,
    initialState
  );

  return (
    <Card className="max-w-2xl shadow-sm">
    <CardHeader><CardTitle>Create administrator</CardTitle><CardDescription>A temporary password will be generated automatically.</CardDescription></CardHeader>
    <CardContent><form action={action} className="flex flex-col gap-4">
      <div className="flex flex-col gap-1">
        <Label htmlFor="username">
          Username
        </Label>
        <Input
          id="username"
          name="username"
          required
        />
      </div>
      <div className="flex flex-col gap-1">
        <Label htmlFor="contactEmail">
          Contact Email (optional)
        </Label>
        <Input
          id="contactEmail"
          name="contactEmail"
          type="email"
        />
      </div>
      {state.error && (
        <p role="alert" className="text-sm text-red-600 dark:text-red-400">
          {state.error}
        </p>
      )}
      {state.notice && (
        <p className="text-sm text-green-700 dark:text-green-400">
          {state.notice}
        </p>
      )}
      <Button
        type="submit"
        disabled={pending}
        className="self-start"
      >
        {pending ? "Creating..." : "Create Admin"}
      </Button>
    </form></CardContent>
    </Card>
  );
}
