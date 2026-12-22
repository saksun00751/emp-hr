import type { ReactNode } from "react";
import Link from "next/link";
import { redirect } from "next/navigation";
import { getCurrentProfile, requiresPasswordChange } from "@/lib/auth";
import { canPerform, getOwnGrants } from "@/lib/permissions";
import { createServerActionSupabaseClient } from "@/lib/supabase/action";
import {
  AdminSidebarNav,
  type AdminNavItem,
  type AdminNavIcon,
  type AdminNavLink,
} from "@/components/admin-sidebar-nav";
import { getPublicSiteSettings } from "@/lib/company-settings";
import { AdminMobileMenu } from "@/components/admin-mobile-menu";
import { SiteLogo } from "@/components/site-logo";
import { ThemeToggle } from "@/components/theme-toggle";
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
  const canViewCorrections = canPerform(profile, "attendance_corrections", "read", grants);
  const canViewCompanySettings = canPerform(
    profile,
    "company_settings",
    "read",
    grants
  );
  const canViewFuel = canPerform(profile, "fuel_stock", "read", grants) || canPerform(profile, "fuel_records", "read", grants);

  const canViewAuditLogs = canPerform(profile, "audit_logs", "read", grants);

  const peopleLinks: AdminNavLink[] = [];
  const organizationLinks: AdminNavLink[] = [];
  const operationsLinks: AdminNavLink[] = [];
  const financeLinks: AdminNavLink[] = [];
  const reportLinks: AdminNavLink[] = [];
  const settingsLinks: AdminNavLink[] = [];

  if (canViewEmployees) {
    peopleLinks.push(
      { type: "link", href: "/admin/employees", icon: "people", label: "พนักงาน", description: "ข้อมูลบุคคล" },
      { type: "link", href: "/admin/attendance", label: "เวลาเข้า-ออกงาน", description: "บันทึกลงเวลาจากแอป" },
      { type: "link", href: "/admin/payslips", label: "สลิปเงินเดือน", description: "อัปโหลดและส่งทาง LINE" },
      { type: "link", href: "/admin/password-resets", icon: "password", label: "คำขอรีเซ็ตรหัสผ่าน", description: "พนักงานลืมรหัสผ่านแอป" }
    );
  }
  if (canViewDepartments) {
    organizationLinks.push({ type: "link", href: "/admin/departments", icon: "organization", label: "แผนก", description: "โครงสร้างองค์กร" });
  }
  if (canViewVehicles) {
    organizationLinks.push({ type: "link", href: "/admin/vehicles", icon: "assets", label: "รถบริษัท", description: "ทรัพย์สินและการผูกกับพนักงาน" });
  }
  if (canViewWorksites) {
    organizationLinks.push({ type: "link", href: "/admin/worksites", label: "ไซต์งาน", description: "ตำแหน่งและรัศมี Check-in" });
  }
  if (canViewLeave) {
    peopleLinks.push(
      { type: "link", href: "/admin/leave", icon: "leave", label: "การลางาน", description: "คำขอลาที่รออนุมัติ" },
      { type: "link", href: "/admin/leave/balances", icon: "leave", label: "โควตาพนักงาน", description: "วันลาคงเหลือรายปี" },
      { type: "link", href: "/admin/leave/types", icon: "categories", label: "ประเภทการลา", description: "สิทธิ์ตามอายุงาน" },
      { type: "link", href: "/admin/leave/holidays", icon: "leave", label: "วันหยุด", description: "ไม่หักโควตาลา" }
    );
  }
  if (canViewRepairs) {
    operationsLinks.push(
      { type: "link", href: "/admin/repairs", icon: "operations", label: "แจ้งซ่อม", description: "คำขออนุมัติจากแอป" },
      { type: "link", href: "/admin/repairs/types", icon: "categories", label: "ประเภทการซ่อม", description: "ตัวเลือกสำหรับพนักงาน" }
    );
  }
  if (canViewCorrections) {
    peopleLinks.push({ type: "link", href: "/admin/attendance-corrections", icon: "history", label: "ขอลงเวลาย้อนหลัง", description: "คำขอจากแอปที่รอเลือกเวลา" });
  }
  if (canViewSupplies) {
    operationsLinks.push(
      { type: "link", href: "/admin/supplies", icon: "supplies", label: "ใบเบิกของ", description: "คำขอเบิกของจากแอป" },
      { type: "link", href: "/admin/supplies/stock", icon: "supplies", label: "คลังเบิกของ", description: "ยอดคงเหลือ รับเข้า ปรับยอด" },
      { type: "link", href: "/admin/supplies/settings", icon: "categories", label: "ตั้งค่าเบิกของ", description: "ประเภท หน่วย และรายการของ" }
    );
  }
  if (canViewExpenses) {
    financeLinks.push(
      { type: "link", href: "/admin/expenses", icon: "finance", label: "เบิกค่าใช้จ่าย", description: "รายการที่รออนุมัติ" },
      { type: "link", href: "/admin/expenses/categories", icon: "categories", label: "หมวดค่าใช้จ่าย", description: "ตัวเลือกสำหรับพนักงาน" }
    );
  }
  if (canViewCompanySettings) {
    settingsLinks.push({ type: "link", href: "/admin/settings", label: "ตั้งค่าเว็บไซต์", description: "ชื่อ โลโก้ และธีม" });
  }
  if (canViewFuel) {
    operationsLinks.push(
      { type: "link", href: "/admin/fuel", label: "ข้อมูลคลังน้ำมัน", description: "สต็อกและรายการเติม", icon: "depot" },
      { type: "link", href: "/admin/fuel/vehicles", label: "ประวัติรายคัน", icon: "assets" },
      { type: "link", href: "/admin/fuel/reports", label: "รายงานรายเดือน", icon: "reports" },
      { type: "link", href: "/admin/fuel/keepers", label: "ผู้จัดการคลังน้ำมัน", description: "พนักงานที่ดูแลแต่ละคลัง", icon: "people" },
      { type: "link", href: "/admin/fuel/settings", label: "ตั้งค่า", icon: "settings" }
    );
  }
  if (canViewAuditLogs && canViewFuel) {
    settingsLinks.push({ type: "link", href: "/admin/logs/fuel", label: "ประวัติการแก้ไขคลังน้ำมัน", description: "ใครแก้อะไรในคลังน้ำมัน", icon: "history" });
  }
  if (profile.role === "owner") {
    settingsLinks.push(
      { type: "link", href: "/admin/admins", icon: "administration", label: "ผู้ดูแลระบบ", description: "บัญชีผู้ดูแล" },
      { type: "link", href: "/admin/permissions", icon: "administration", label: "สิทธิ์การเข้าถึง", description: "สิทธิ์ตามบทบาท" },
      { type: "link", href: "/admin/reset", icon: "administration", label: "ล้างข้อมูล", description: "คืนค่าแบบระบบใหม่" }
    );
  }

  const reportIcons: Record<(typeof REPORT_DEFINITIONS)[number]["slug"], AdminNavIcon> = {
    employees: "people",
    attendance: "attendance",
    leave: "leave",
    departments: "organization",
    vehicles: "assets",
    worksites: "worksites",
    repairs: "operations",
    expenses: "finance",
  };
  for (const report of REPORT_DEFINITIONS) {
    if (canPerform(profile, report.resource, "read", grants)) {
      reportLinks.push({
        type: "link",
        href: `/admin/reports/${report.slug}`,
        label: report.label,
        icon: reportIcons[report.slug],
        description: report.description,
      });
    }
  }
  if (canViewFuel) {
    reportLinks.push({
      type: "link",
      href: "/admin/fuel/reports",
      label: "คลังน้ำมัน",
      icon: "fuel",
      description: "รับเข้า จ่ายออก และยอดคงเหลือรายเดือน",
    });
  }

  const availableLinks = new Map(
    [...peopleLinks, ...organizationLinks, ...operationsLinks, ...financeLinks, ...settingsLinks]
      .map((link) => [link.href, link])
  );
  const navItems: AdminNavItem[] = [
    { type: "link", href: "/admin", label: "แดชบอร์ด", description: "ภาพรวมระบบ", icon: "dashboard" },
  ];
  const addLink = (href: string, icon: AdminNavLink["icon"]) => {
    const link = availableLinks.get(href);
    if (link) navItems.push({ ...link, icon });
  };
  const addGroup = (
    id: string,
    label: string,
    icon: AdminNavIcon,
    childHrefs: string[],
    parentHref?: string
  ) => {
    const parent = parentHref ? availableLinks.get(parentHref) : undefined;
    const children = childHrefs.flatMap((href) => {
      const link = availableLinks.get(href);
      return link ? [link] : [];
    });
    if (children.length) {
      navItems.push({ type: "group", id, label, icon, href: parent?.href, children });
    } else if (parent) {
      navItems.push({ ...parent, icon });
    }
  };

  // Follow docs/sidemenu.md from top to bottom, including its nested items.
  addGroup("employees", "บุคลากร", "people", ["/admin/employees", "/admin/departments"]);
  addLink("/admin/worksites", "worksites");
  addLink("/admin/attendance", "attendance");
  addLink("/admin/payslips", "payslips");
  addGroup("requests", "คำขอ", "requests", ["/admin/password-resets", "/admin/attendance-corrections"]);
  addGroup("leave", "การลา", "leave", ["/admin/leave", "/admin/leave/balances", "/admin/leave/types", "/admin/leave/holidays"]);
  addGroup("assets", "ทรัพย์สินบริษัท", "assets", ["/admin/vehicles"]);
  addGroup("fuel", "คลังน้ำมัน", "fuel", ["/admin/fuel", "/admin/fuel/vehicles", "/admin/fuel/reports", "/admin/fuel/keepers", "/admin/fuel/settings"]);
  addGroup("repairs", "การซ่อม", "operations", ["/admin/repairs", "/admin/repairs/types"]);
  addGroup("supplies", "เบิกของ", "supplies", ["/admin/supplies", "/admin/supplies/stock", "/admin/supplies/settings"]);
  addGroup("expenses", "ค่าใช้จ่าย", "finance", ["/admin/expenses", "/admin/expenses/categories"]);
  if (reportLinks.length) {
    navItems.push({ type: "group", id: "reports", label: "รายงาน", icon: "reports", children: reportLinks });
  }
  addGroup("logs", "Log", "history", ["/admin/logs/fuel"]);
  addGroup("administration", "ผู้ดูแลระบบและสิทธิ์", "administration", ["/admin/admins", "/admin/permissions", "/admin/reset"]);
  addLink("/admin/settings", "settings");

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
            <span className="block text-xs uppercase tracking-[0.18em] text-primary">ระบบหลังบ้าน</span>
          </span>
        </Link>
        <div className="flex flex-1 flex-col overflow-y-auto px-3 py-5">
          <AdminSidebarNav items={navItems} />
        </div>
        <p className="border-t border-primary/10 px-6 py-4 text-xs text-muted-foreground">HR workspace · {roleLabel}</p>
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
              <p className="truncate text-xs text-muted-foreground">{siteSettings.company_name}</p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <div className="hidden lg:block">
              <ThemeToggle initialPreference={profile.theme_preference} iconOnly />
            </div>
            <AdminProfileMenu username={profile.username} displayName={profile.display_name} roleLabel={roleLabel} />
          </div>
        </header>
        <AdminBreadcrumbs />
        {children}
      </main>
    </div>
  );
}
