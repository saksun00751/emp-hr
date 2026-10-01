import type { ReactNode } from "react";
import Link from "next/link";
import { redirect } from "next/navigation";
import { getCurrentProfile, requiresPasswordChange } from "@/lib/auth";
import { canPerform, getOwnGrants } from "@/lib/permissions";
import { createServerActionSupabaseClient } from "@/lib/supabase/action";
import {
  AdminSidebarNav,
  type AdminNavItem,
  type AdminNavLink,
} from "@/components/admin-sidebar-nav";
import { getPublicSiteSettings } from "@/lib/company-settings";
import { AdminMobileMenu } from "@/components/admin-mobile-menu";
import { SiteLogo } from "@/components/site-logo";
import { AdminProfileMenu } from "@/components/admin-profile-menu";
import { AdminBreadcrumbs } from "@/components/admin-breadcrumbs";
import { REPORT_DEFINITIONS } from "@/lib/report-catalog";

/**
 * Ticket 03: server-side gate for every route under /admin, not just the
 * top-level page. A layout wraps all of its segment's pages, so this
 * check runs before any current or future admin route renders — a direct
 * navigation to some other /admin/* route can't bypass the
 * forced-password-change requirement just because that route's own page
 * component doesn't happen to check for it.
 *
 * `redirect()` throws internally and is caught by Next.js before the
 * child page renders, so an account with `must_change_password = true`
 * never reaches any admin route's content, only /change-password.
 *
 * Ticket 06: also the single place the theme toggle control is rendered,
 * so it's automatically visible on every /admin/* screen. Deliberately
 * NOT placed on /login or /change-password (outside this layout's route
 * segment): at /login there's no signed-in account yet to persist a
 * preference against, and /change-password is a narrow, single-purpose
 * gate a signed-in account passes through once.
 *
 * **UI pass (DESIGN.md, "back office" restructure)**: this is now a
 * sidebar shell, not a top header bar — the standard back-office layout
 * (persistent left nav, content to the right) instead of the flat
 * pill-nav-under-a-header this app started with. The permission-gated
 * navigation tree is still computed server-side here (same `canPerform`
 * checks as before); only the *rendering* of that tree — which needs the active
 * route for highlighting — moved into the client-side
 * `AdminSidebarNav`, since `usePathname()` isn't available in this async
 * Server Component.
 */
export default async function AdminLayout({
  children,
}: {
  children: ReactNode;
}) {
  const supabase = await createServerActionSupabaseClient();
  const profile = await getCurrentProfile(supabase);
  const siteSettings = await getPublicSiteSettings();

  if (!profile) {
    redirect("/login");
  }

  if (requiresPasswordChange(profile)) {
    redirect("/change-password");
  }

  // canPerform short-circuits Owners to true on every resource, so these
  // three checks alone (no separate `profile.role === "owner"` branch
  // needed below) already cover both "I'm the Owner" and "I'm an Admin
  // with this specific read grant" — see lib/permissions.ts.
  const grants = profile.role === "owner" ? [] : await getOwnGrants(supabase);
  const canViewEmployees = canPerform(profile, "employees", "read", grants);
  const canViewDepartments = canPerform(profile, "departments", "read", grants);
  const canViewVehicles = canPerform(profile, "vehicles", "read", grants);
  const canViewWorksites = canPerform(profile, "worksites", "read", grants);
  const canViewLeave = canPerform(profile, "leave", "read", grants);
  const canViewRepairs = canPerform(profile, "repairs", "read", grants);
  const canViewExpenses = canPerform(profile, "expenses", "read", grants);
  const canViewSupplies = canPerform(profile, "supplies", "read", grants);
  const canViewCompanySettings = canPerform(
    profile,
    "company_settings",
    "read",
    grants
  );
  const canViewFuel = canPerform(profile, "fuel_stock", "read", grants) || canPerform(profile, "fuel_records", "read", grants);

  const peopleLinks: AdminNavLink[] = [];
  const organizationLinks: AdminNavLink[] = [];
  const operationsLinks: AdminNavLink[] = [];
  const financeLinks: AdminNavLink[] = [];
  const reportLinks: AdminNavLink[] = [];
  const settingsLinks: AdminNavLink[] = [];

  if (canViewEmployees) {
    peopleLinks.push(
      { type: "link", href: "/admin/employees", label: "พนักงาน", description: "ข้อมูลบุคคล" },
      { type: "link", href: "/admin/attendance", label: "เวลาเข้า-ออกงาน", description: "บันทึกลงเวลาจากแอป" },
      { type: "link", href: "/admin/payslips", label: "สลิปเงินเดือน", description: "อัปโหลดและส่งทาง LINE" },
      { type: "link", href: "/admin/password-resets", label: "คำขอรีเซ็ตรหัสผ่าน", description: "พนักงานลืมรหัสผ่านแอป" }
    );
  }
  if (canViewDepartments) {
    organizationLinks.push({ type: "link", href: "/admin/departments", label: "แผนก", description: "โครงสร้างองค์กร" });
  }
  if (canViewVehicles) {
    organizationLinks.push({ type: "link", href: "/admin/vehicles", label: "รถบริษัท", description: "ทรัพย์สินและการผูกกับพนักงาน" });
  }
  if (canViewWorksites) {
    organizationLinks.push({ type: "link", href: "/admin/worksites", label: "ไซต์งาน", description: "ตำแหน่งและรัศมี Check-in" });
  }
  if (canViewLeave) {
    peopleLinks.push(
      { type: "link", href: "/admin/leave", label: "การลางาน", description: "คำขอลาที่รออนุมัติ" },
      { type: "link", href: "/admin/leave/types", label: "ประเภทการลา", description: "ประเภทและโควตาวันลา" }
    );
  }
  if (canViewRepairs) {
    operationsLinks.push(
      { type: "link", href: "/admin/repairs", label: "แจ้งซ่อม", description: "คำขออนุมัติจากแอป" },
      { type: "link", href: "/admin/repairs/types", label: "ประเภทการซ่อม", description: "ตัวเลือกสำหรับพนักงาน" }
    );
  }
  if (canViewSupplies) {
    operationsLinks.push({ type: "link", href: "/admin/supplies", label: "เบิกของ", description: "คำขอเบิกของจากแอป" });
  }
  if (canViewExpenses) {
    financeLinks.push(
      { type: "link", href: "/admin/expenses", label: "เบิกค่าใช้จ่าย", description: "รายการที่รออนุมัติ" },
      { type: "link", href: "/admin/expenses/categories", label: "หมวดค่าใช้จ่าย", description: "ตัวเลือกสำหรับพนักงาน" }
    );
  }
  if (canViewCompanySettings) {
    settingsLinks.push({ type: "link", href: "/admin/settings", label: "ตั้งค่าเว็บไซต์", description: "ชื่อ โลโก้ และธีม" });
  }
  if (canViewFuel) {
    operationsLinks.unshift({ type: "link", href: "/admin/fuel", label: "คลังน้ำมัน", description: "สต็อกและรายการเติม" });
  }
  if (profile.role === "owner") {
    settingsLinks.push(
      { type: "link", href: "/admin/admins", label: "ผู้ดูแลระบบ", description: "บัญชีผู้ดูแล" },
      { type: "link", href: "/admin/permissions", label: "สิทธิ์การเข้าถึง", description: "สิทธิ์ตามบทบาท" }
    );
  }

  for (const report of REPORT_DEFINITIONS) {
    if (canPerform(profile, report.resource, "read", grants)) {
      reportLinks.push({
        type: "link",
        href: `/admin/reports/${report.slug}`,
        label: report.label,
        description: report.description,
      });
    }
  }
  if (canViewFuel) {
    reportLinks.push({
      type: "link",
      href: "/admin/fuel/reports",
      label: "คลังน้ำมัน",
      description: "รับเข้า จ่ายออก และยอดคงเหลือรายเดือน",
    });
  }

  const navItems: AdminNavItem[] = [
    { type: "link", href: "/admin", label: "แดชบอร์ด", description: "ภาพรวมระบบ", icon: "dashboard" },
  ];
  if (peopleLinks.length) navItems.push({ type: "group", id: "people", label: "บุคลากร", description: "พนักงาน เวลา และการลา", icon: "people", children: peopleLinks });
  if (organizationLinks.length) navItems.push({ type: "group", id: "organization", label: "โครงสร้างและทรัพย์สิน", description: "หน่วยงาน ไซต์ และรถ", icon: "organization", children: organizationLinks });
  if (operationsLinks.length) navItems.push({ type: "group", id: "operations", label: "งานปฏิบัติการ", description: "น้ำมันและงานซ่อม", icon: "operations", children: operationsLinks });
  if (financeLinks.length) navItems.push({ type: "group", id: "finance", label: "ค่าใช้จ่าย", description: "รายการเบิกและหมวด", icon: "finance", children: financeLinks });
  if (reportLinks.length) navItems.push({ type: "group", id: "reports", label: "รายงาน", description: "สรุปข้อมูลแยกตามเมนู", icon: "reports", children: reportLinks });
  if (settingsLinks.length) navItems.push({ type: "group", id: "settings", label: "การตั้งค่า", description: "เว็บไซต์ บัญชี และสิทธิ์", icon: "settings", children: settingsLinks });
  navItems.push({ type: "link", href: "/admin/profile", label: "โปรไฟล์", description: "บัญชีและรหัสผ่านของฉัน", icon: "profile" });

  const roleLabel = profile.role === "owner" ? "เจ้าของระบบ" : "ผู้ดูแลระบบ";

  return (
    <div className="flex min-h-screen flex-1 flex-col bg-background text-foreground lg:flex-row">
      <aside className="hidden shrink-0 flex-col border-primary/15 bg-card lg:sticky lg:top-0 lg:flex lg:h-screen lg:w-[264px] lg:border-r">
        <Link
          href="/admin"
          className="flex items-center gap-3 border-b border-primary/10 px-6 py-5"
        >
          <SiteLogo logoUrl={siteSettings.logo_url} name={siteSettings.company_name} />
          <span>
            <span className="block text-[15px] font-semibold tracking-tight text-slate-900 dark:text-white">{siteSettings.company_name}</span>
            <span className="block text-[11px] uppercase tracking-[0.18em] text-primary">ระบบหลังบ้าน</span>
          </span>
        </Link>
        <div className="flex flex-1 flex-col overflow-y-auto px-3 py-5">
          <AdminSidebarNav items={navItems} />
        </div>
        <p className="border-t border-primary/10 px-6 py-4 text-[11px] text-muted-foreground">HR workspace · {roleLabel}</p>
      </aside>
      <main data-theme-content className="flex min-w-0 flex-1 flex-col overflow-x-hidden">
        <header className="sticky top-0 z-40 flex h-16 items-center justify-between border-b border-primary/15 bg-background/85 px-4 backdrop-blur-xl sm:px-6 lg:px-8">
          <div className="flex min-w-0 items-center gap-3">
            <AdminMobileMenu
              items={navItems}
              siteName={siteSettings.company_name}
              logoUrl={siteSettings.logo_url}
              username={profile.username}
              displayName={profile.display_name}
              roleLabel={roleLabel}
              themePreference={profile.theme_preference}
            />
            <div className="min-w-0">
              <p className="truncate text-sm font-semibold text-foreground">พื้นที่ทำงานฝ่ายบุคคล</p>
              <p className="truncate text-[11px] text-muted-foreground">{siteSettings.company_name}</p>
            </div>
          </div>
          <AdminProfileMenu username={profile.username} displayName={profile.display_name} roleLabel={roleLabel} />
        </header>
        <AdminBreadcrumbs />
        {children}
      </main>
    </div>
  );
}
