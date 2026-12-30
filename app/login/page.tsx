import { redirect } from "next/navigation";
import { getCurrentProfile, requiresPasswordChange } from "@/lib/auth";
import { createServerActionSupabaseClient } from "@/lib/supabase/action";
import { LoginForm } from "./login-form";
import { getPublicSiteSettings } from "@/lib/company-settings";
import { SiteLogo } from "@/components/site-logo";
import { safeNextPath } from "@/lib/telegram-link";

export const metadata = {
  title: "เข้าสู่ระบบ",
};

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string | string[] }>;
}) {
  const { next: rawNext } = await searchParams;
  const next = safeNextPath(typeof rawNext === "string" ? rawNext : null);
  const supabase = await createServerActionSupabaseClient();
  const profile = await getCurrentProfile(supabase);
  const siteSettings = await getPublicSiteSettings();

  if (profile) {
    redirect(requiresPasswordChange(profile) ? "/change-password" : next ?? "/admin");
  }

  return (
    <div className="grid min-h-screen flex-1 bg-slate-100 dark:bg-slate-950 lg:grid-cols-[1.1fr_0.9fr]">
      <section className="hidden flex-col justify-between bg-slate-950 p-12 text-white lg:flex">
        <div className="flex items-center gap-3"><SiteLogo logoUrl={siteSettings.logo_url} name={siteSettings.company_name} size={44} /><div><p className="font-semibold">{siteSettings.company_name}</p><p className="text-xs uppercase tracking-[0.18em] text-slate-400">แบ็กออฟฟิศ</p></div></div>
        <div className="max-w-lg"><p className="mb-5 text-xs font-semibold uppercase tracking-[0.18em] text-blue-400">พื้นที่ทำงานฝ่ายบุคคล</p><h1 className="text-5xl font-semibold leading-[1.08] tracking-tight">งานบุคคลของคุณ รวมไว้ในที่เดียว</h1><p className="mt-5 max-w-md text-sm leading-6 text-slate-400">จัดการข้อมูลพนักงาน สิทธิ์การเข้าถึงของผู้ดูแลระบบ และการตั้งค่าเว็บไซต์</p></div>
        <p className="text-xs text-slate-600">สำหรับเจ้าหน้าที่ที่ได้รับอนุญาตเท่านั้น</p>
      </section>
      <section data-theme-content className="flex items-center justify-center px-6 py-12">
      <div className="flex w-full max-w-sm flex-col gap-7">
        <div className="flex items-center gap-3 lg:hidden"><SiteLogo logoUrl={siteSettings.logo_url} name={siteSettings.company_name} /><span className="font-semibold">{siteSettings.company_name}</span></div>
        <div><p className="text-xs font-semibold uppercase tracking-[0.16em] text-blue-600 dark:text-blue-400">การเข้าถึงที่ได้รับอนุญาต</p><h2 className="mt-2 text-3xl font-semibold tracking-tight">เข้าสู่ระบบของคุณ</h2><p className="mt-2 text-sm text-slate-500 dark:text-slate-400">กรอกชื่อผู้ใช้และรหัสผ่านของเจ้าของระบบหรือผู้ดูแลระบบ</p></div>
        <LoginForm next={next} />
      </div>
      </section>
    </div>
  );
}
