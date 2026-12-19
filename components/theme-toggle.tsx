"use client";

import { Moon, Sun } from "lucide-react";
import { useActionState, useState } from "react";
import { setThemeAction, type ThemeActionState } from "@/app/admin/actions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

const initialState: ThemeActionState = {};

/**
 * Ticket 06: visible control that toggles the admin panel between light
 * and dark mode. Rendered once in app/admin/layout.tsx's shared header, so
 * it appears on every route under /admin (currently /admin, /admin/admins,
 * /admin/permissions).
 *
 * `initialPreference` is the signed-in account's
 * `profiles.theme_preference`; `null` (never set) means light.
 */
export function ThemeToggle({
  initialPreference,
  iconOnly = false,
}: {
  initialPreference: "light" | "dark" | null;
  iconOnly?: boolean;
}) {
  const [state, formAction, pending] = useActionState(
    setThemeAction,
    initialState
  );
  const [isDark, setIsDark] = useState(initialPreference === "dark");

  const next: "light" | "dark" = isDark ? "light" : "dark";

  return (
    <form
      action={formAction}
      onSubmit={() => {
        // Optimistic: flip the <html> class immediately instead of
        // waiting on the Server Action round-trip + revalidation, so the
        // toggle feels instant. The server write (and its RLS/service-role
        // path, see lib/theme.ts) remains the source of truth for what
        // actually persists across sessions; `state.error` below surfaces
        // if that write fails.
        document.documentElement.classList.toggle("dark", next === "dark");
        setIsDark(next === "dark");
      }}
    >
      <Input type="hidden" name="preference" value={next} />
      <Button
        type="submit"
        disabled={pending}
        size={iconOnly ? "icon" : undefined}
        aria-label={next === "dark" ? "เปลี่ยนเป็นโหมดมืด" : "เปลี่ยนเป็นโหมดสว่าง"}
        title={next === "dark" ? "โหมดมืด" : "โหมดสว่าง"}
        className={
          iconOnly
            ? "size-10 rounded-lg border border-primary/20 bg-background/75 text-foreground shadow-sm transition hover:bg-primary/10 hover:text-primary"
            : "rounded-lg border border-primary/20 bg-background/60 px-3 py-2 text-xs font-medium text-foreground transition hover:bg-primary/10 hover:text-primary"
        }
      >
        {iconOnly ? (isDark ? <Sun /> : <Moon />) : isDark ? "โหมดสว่าง" : "โหมดมืด"}
      </Button>
      {state.error && (
        <p
          role="alert"
          className="mt-1 text-right text-xs text-red-600 dark:text-red-400"
        >
          {state.error}
        </p>
      )}
    </form>
  );
}
