import Link from "next/link";
import { redirect } from "next/navigation";
import { getCurrentProfile } from "@/lib/auth";
import { listAllExpenseCategories, PermissionDeniedError } from "@/lib/expense-categories";
import { canPerform, getOwnGrants } from "@/lib/permissions";
import { createServerActionSupabaseClient } from "@/lib/supabase/action";
import { CreateExpenseCategoryForm } from "./create-category-form";
import { ExpenseCategoryRow } from "./category-row";
import { GuideButton } from "@/app/admin/_components/guide-button";

export const metadata = {
  title: "หมวดค่าใช้จ่าย",
};

export default async function ExpenseCategoriesPage() {
  const supabase = await createServerActionSupabaseClient();
  const profile = await getCurrentProfile(supabase);
  if (!profile) redirect("/login");

  const grants = profile.role === "owner" ? [] : await getOwnGrants(supabase);
  const canCreate = canPerform(profile, "expenses", "create", grants);
  const canUpdate = canPerform(profile, "expenses", "update", grants);
  const canDelete = canPerform(profile, "expenses", "delete", grants);

  let types;
  try {
    types = await listAllExpenseCategories(supabase);
  } catch (err) {
    if (err instanceof PermissionDeniedError) {
      return (
        <div className="flex flex-1 flex-col gap-4 px-5 py-7 lg:px-8 lg:py-9">
          <h1 className="text-3xl font-semibold tracking-tight">หมวดค่าใช้จ่าย</h1>
          <p className="text-sm text-zinc-600 dark:text-zinc-400">
            คุณไม่มีสิทธิ์ดูการตั้งค่าเบิกค่าใช้จ่าย กรุณาขอให้เจ้าของระบบให้สิทธิ์
            <code>expenses:read</code> ในหน้าสิทธิ์การเข้าถึง
          </p>
        </div>
      );
    }
    throw err;
  }

  return (
    <div className="admin-page">
      <div className="admin-page-header">
        <div className="flex flex-col gap-2">
          <p className="admin-eyebrow">
            <Link href="/admin/expenses" className="hover:underline">เบิกค่าใช้จ่าย</Link> / หมวดค่าใช้จ่าย
          </p>
          <h1 className="text-3xl font-semibold tracking-tight">หมวดค่าใช้จ่าย</h1>
          <p className="text-sm text-zinc-600 dark:text-zinc-400">
            ประเภทที่เปิดใช้งานจะแสดงให้พนักงานเลือกในแอปตามลำดับที่กำหนด
          </p>
        </div>
        {canCreate && <CreateExpenseCategoryForm />}
        <GuideButton guide="expenseCategories" />
      </div>

      {types.length === 0 ? (
        <p className="admin-empty">ยังไม่มีหมวดค่าใช้จ่าย — เพิ่มประเภทแรก เช่น ค่าเดินทาง ค่าอาหาร ค่าวัสดุ</p>
      ) : (
        <ul className="grid gap-3 lg:grid-cols-2">
          {types.map((type) => (
            <ExpenseCategoryRow key={type.id} category={type} canUpdate={canUpdate} canDelete={canDelete} />
          ))}
        </ul>
      )}
    </div>
  );
}
