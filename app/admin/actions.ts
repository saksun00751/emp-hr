"use server";

import { redirect } from "next/navigation";
import { signOut } from "@/lib/auth";
import { createServerActionSupabaseClient } from "@/lib/supabase/action";

/** Ends the session (Auth Login logout) and returns to the login screen. */
export async function logoutAction(): Promise<void> {
  const supabase = await createServerActionSupabaseClient();
  await signOut(supabase);
  redirect("/login");
}
