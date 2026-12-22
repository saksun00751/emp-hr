import { redirect } from "next/navigation";
import { getCurrentProfile } from "@/lib/auth";
import { createServerActionSupabaseClient } from "@/lib/supabase/action";
import { ResetList } from "./reset-list";
import { GuideButton } from "@/app/admin/_components/guide-button";

export const metadata = { title: "ล้างข้อมูล" };

export default async function ResetPage() {
  const supabase = await createServerActionSupabaseClient();
  const profile = await getCurrentProfile(supabase);
  if (!profile) redirect("/login");
  if (profile.role !== "owner") redirect("/admin");

  return (
    <div className="space-y-6 p-4 sm:p-6 lg:p-8">
      <header className="space-y-1">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <h1 className="text-2xl font-semibold tracking-tight">ล้างข้อมูล</h1>
            <p className="text-sm text-muted-foreground">ลบข้อมูลทีละเมนู ลบแล้วกู้คืนในระบบไม่ได้ ควรสำรองฐานข้อมูลก่อน</p>
          </div>
          <GuideButton guide="reset" />
        </div>
      </header>
      <ResetList />
    </div>
  );
}
