import { redirect } from "next/navigation";
import { getCurrentProfile } from "@/lib/auth";
import { getOwnLinkedEmployee, listEmployees } from "@/lib/employees";
import { listAdmins } from "@/lib/admins";
import { getCompanySettings } from "@/lib/company-settings";
import { PermissionDeniedError } from "@/lib/permissions";
import { createServerActionSupabaseClient } from "@/lib/supabase/action";
import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { Users, ShieldCheck, Settings2, ArrowUpRight } from "lucide-react";

export const metadata = {
  title: "Admin panel - Emp-HR",
};

/**
 * Dashboard/welcome content for the admin panel. Navigation, account
 * identity, logout, and the theme toggle all live in the persistent
 * header now (app/admin/layout.tsx, per the DESIGN.md UI pass) — this
 * page only owns content specific to landing here, not chrome shared by
 * every /admin/* route.
 */
export default async function AdminPage() {
  const supabase = await createServerActionSupabaseClient();
  const profile = await getCurrentProfile(supabase);

  if (!profile) {
    redirect("/login");
  }

  const linkedEmployee = await getOwnLinkedEmployee(supabase, profile);

  const links = profile.role === "owner"
    ? [["/admin/employees", "Employee records", "Manage workforce information"], ["/admin/admins", "Admin accounts", "Control back office access"], ["/admin/permissions", "Permissions", "Review access by resource"]]
    : [["/admin/employees", "Employee records", "View your available workforce tools"], ["/admin/settings", "Company settings", "View company configuration"]];

  // Each fetch is independently permission-gated (requireCan/requireOwner
  // per lib/employees.ts, lib/admins.ts, lib/company-settings.ts) — a
  // PermissionDeniedError just means this Admin can't see that stat, not
  // an error, so the tile is dropped rather than the page failing.
  async function statOrNull<T>(fetch: () => Promise<T>): Promise<T | null> {
    try {
      return await fetch();
    } catch (err) {
      if (err instanceof PermissionDeniedError) {
        return null;
      }
      throw err;
    }
  }

  const [employeeCount, adminCount, companySettings] = await Promise.all([
    statOrNull(() => listEmployees(supabase)).then((rows) => rows?.length ?? null),
    profile.role === "owner"
      ? statOrNull(() => listAdmins(supabase)).then((rows) => rows?.length ?? null)
      : Promise.resolve(null),
    statOrNull(() => getCompanySettings(supabase)),
  ]);

  const stats = [
    employeeCount !== null && { label: "Employee records", value: String(employeeCount), href: "/admin/employees", icon: Users },
    profile.role === "owner" && adminCount !== null && { label: "Admin accounts", value: String(adminCount), href: "/admin/admins", icon: ShieldCheck },
    companySettings && { label: "Company settings", value: companySettings.company_name, href: "/admin/settings", icon: Settings2 },
  ].filter((stat): stat is { label: string; value: string; href: string; icon: typeof Users } => Boolean(stat));

  return (
    <div className="flex flex-1 flex-col gap-8 px-5 py-7 lg:px-10 lg:py-9">
      <div className="flex flex-col gap-2">
        <p className="text-xs font-semibold uppercase tracking-[0.16em] text-blue-600 dark:text-blue-400">Overview</p>
        <h1 className="text-3xl font-semibold tracking-tight">Good morning, {profile.username}</h1>
        <p className="text-sm text-slate-500 dark:text-slate-400">Your HR operations workspace at a glance.</p>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {stats.map(({ label, value, href, icon: Icon }) => <Link key={href} href={href} className="group rounded-2xl border border-slate-200/80 bg-white p-5 shadow-sm transition hover:-translate-y-0.5 hover:border-blue-200 hover:shadow-md dark:border-slate-800 dark:bg-slate-900 dark:hover:border-blue-900"><div className="flex items-start justify-between"><span className="grid size-10 place-items-center rounded-xl bg-blue-50 text-blue-600 dark:bg-blue-950/50 dark:text-blue-400"><Icon className="size-5" /></span><ArrowUpRight className="size-4 text-slate-300 transition group-hover:text-blue-500" /></div><p className="mt-5 text-2xl font-semibold tracking-tight">{value}</p><p className="mt-1 text-sm text-slate-500">{label}</p></Link>)}
      </div>

      <section>
        <div className="mb-4 flex items-end justify-between"><div><h2 className="text-base font-semibold">Quick access</h2><p className="mt-1 text-xs text-slate-500">Tools available to your {profile.role} account</p></div><Badge variant="secondary" className="capitalize">{profile.role}</Badge></div>
        <Card className="gap-0 overflow-hidden py-0 shadow-sm">
          {links.map(([href, title, description], index) => <Link key={href} href={href} className={`group flex items-center justify-between gap-4 px-5 py-4 transition hover:bg-slate-50 dark:hover:bg-slate-800/60 ${index ? "border-t border-slate-100 dark:border-slate-800" : ""}`}><div><p className="text-sm font-medium text-slate-800 dark:text-slate-100">{title}</p><p className="mt-0.5 text-xs text-slate-500">{description}</p></div><span className="text-lg text-slate-300 transition group-hover:translate-x-1 group-hover:text-blue-600">→</span></Link>)}
        </Card>
      </section>
      {linkedEmployee && (
        <section className="border-l-2 border-blue-600 pl-4"><p className="text-xs font-medium uppercase tracking-wide text-slate-400">Your employee record</p><p className="mt-1 text-sm font-semibold">{linkedEmployee.name}</p><p className="text-xs text-slate-500">{linkedEmployee.position}</p></section>
      )}
    </div>
  );
}
