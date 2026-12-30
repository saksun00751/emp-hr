import { redirect } from "next/navigation";
import { getCurrentProfile } from "@/lib/auth";
import { createServerActionSupabaseClient } from "@/lib/supabase/action";
import { ChangePasswordForm } from "./change-password-form";
import { EditProfileForm } from "./edit-profile-form";
import { TelegramCard } from "./telegram-card";
import { telegramLinkStore } from "@/lib/telegram-link";

export const metadata = {
  title: "โปรไฟล์ของฉัน",
};

/**
 * Self-service profile view: every signed-in Owner/Admin can reach this —
 * unlike the rest of `/admin/*`, it isn't gated by the permission matrix,
 * since it only ever shows/acts on the caller's own account (never
 * another account's). Password changes go through `changeOwnPasswordAction`
 * (app/admin/profile/actions.ts), separate from the forced first-login
 * flow at `/change-password`.
 */
export default async function ProfilePage() {
  const supabase = await createServerActionSupabaseClient();
  const profile = await getCurrentProfile(supabase);

  if (!profile) {
    redirect("/login");
  }

  // Optional section: the profile must still open if this lookup fails.
  const telegramLink = await telegramLinkStore().findLink(profile.id).catch(() => null);
  const roleLabel = profile.role === "owner" ? "เจ้าของระบบ" : "ผู้ดูแลระบบ";

  return (
    <div className="admin-page">
      <div className="admin-page-header">
        <div><p className="admin-eyebrow">บัญชีของฉัน</p>
        <h1 className="text-3xl font-semibold tracking-tight">โปรไฟล์ของฉัน</h1>
        <p className="text-sm text-zinc-600 dark:text-zinc-400">
          ดูและแก้ไขข้อมูลบัญชี และเปลี่ยนรหัสผ่านของคุณเอง
        </p></div>
      </div>

      <div className="admin-panel flex w-full max-w-3xl flex-col gap-6 p-6">
        <div className="flex items-start justify-between gap-4">
          <dl className="grid flex-1 gap-4 sm:grid-cols-2">
          <div>
            <dt className="text-xs font-medium uppercase tracking-wide text-slate-400">ชื่อที่ใช้แสดง</dt>
            <dd className="mt-1 text-sm font-medium text-slate-800 dark:text-slate-100">{profile.display_name}</dd>
          </div>
          <div>
            <dt className="text-xs font-medium uppercase tracking-wide text-slate-400">ชื่อผู้ใช้</dt>
            <dd className="mt-1 text-sm font-medium text-slate-800 dark:text-slate-100">{profile.username}</dd>
          </div>
          <div>
            <dt className="text-xs font-medium uppercase tracking-wide text-slate-400">บทบาท</dt>
            <dd className="mt-1 text-sm font-medium text-slate-800 dark:text-slate-100">{roleLabel}</dd>
          </div>
          <div>
            <dt className="text-xs font-medium uppercase tracking-wide text-slate-400">เบอร์ติดต่อ</dt>
            <dd className="mt-1 text-sm text-slate-600 dark:text-slate-300">{profile.contact_phone ?? "ไม่ได้ระบุ"}</dd>
          </div>
          <div>
            <dt className="text-xs font-medium uppercase tracking-wide text-slate-400">สถานะบัญชี</dt>
            <dd className="mt-1 text-sm text-slate-600 dark:text-slate-300">{profile.is_active ? "ใช้งานอยู่" : "ปิดใช้งานแล้ว"}</dd>
          </div>
          </dl>
          <EditProfileForm username={profile.username} displayName={profile.display_name} contactPhone={profile.contact_phone} />
        </div>

        <div>
          <ChangePasswordForm />
        </div>

        <TelegramCard telegramUserId={telegramLink?.telegramUserId ?? null} />
      </div>
    </div>
  );
}
