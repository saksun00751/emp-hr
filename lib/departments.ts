import type { SupabaseClient } from "@supabase/supabase-js";
import { requirePermission } from "./permissions";
import { createServiceRoleSupabaseClient } from "./supabase/admin";

export { PermissionDeniedError } from "./permissions";

/**
 * Departments — the picker list backing an Employment's `department_id`
 * (migration 20260915083000_people_departments_employments.sql), gated by
 * the `departments` permission-matrix resource. Same two-layer pattern as
 * `lib/employees.ts`: `requirePermission` here, `departments_access` RLS
 * as the second gate on the caller's own client.
 */

export interface Department {
  id: string;
  name: string;
  is_active: boolean;
  positions: DepartmentPosition[];
}

export interface DepartmentPosition {
  id: string;
  department_id: string;
  name: string;
  is_active: boolean;
}

const DEPARTMENT_COLUMNS = "id, name, is_active";
const POSITION_COLUMNS = "id, department_id, name, is_active";

/** Deletes an unused department and its positions atomically via foreign keys. */
export async function deleteDepartment(supabase: SupabaseClient, id: string): Promise<void> {
  await requireCan(supabase, "delete");
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) {
    throw new Error("ไม่พบแผนกที่เลือก");
  }
  const { data, error } = await createServiceRoleSupabaseClient()
    .from("departments").delete().eq("id", id).select("id").maybeSingle();
  if (error) {
    if (error.code === "23503") {
      throw new Error("ไม่สามารถลบแผนกได้ เนื่องจากมีข้อมูลพนักงานอ้างอิงแผนกหรือตำแหน่งในแผนกนี้ กรุณาย้ายสังกัดและตำแหน่งก่อน");
    }
    throw new Error(error.message);
  }
  if (!data) throw new Error("ไม่พบแผนกที่เลือก หรือแผนกถูกลบไปแล้ว");
}

function requireCan(supabase: SupabaseClient, action: "create" | "read" | "update" | "delete") {
  return requirePermission(supabase, "departments", action);
}

/** Lists every active Department. Requires `departments:read`. */
export async function listDepartments(
  supabase: SupabaseClient
): Promise<Department[]> {
  await requireCan(supabase, "read");

  const [{ data, error }, { data: positions, error: positionsError }] = await Promise.all([
    supabase.from("departments").select(DEPARTMENT_COLUMNS).eq("is_active", true).order("name"),
    supabase.from("department_positions").select(POSITION_COLUMNS).eq("is_active", true).order("name"),
  ]);

  if (error || positionsError) {
    throw new Error(error?.message ?? positionsError?.message);
  }

  const positionRows = (positions ?? []) as DepartmentPosition[];
  return ((data ?? []) as Omit<Department, "positions">[]).map((department) => ({
    ...department,
    positions: positionRows.filter((position) => position.department_id === department.id),
  }));
}

export interface CreateDepartmentInput {
  name: string;
}

/**
 * Creates a new Department. Requires `departments:create`.
 *
 * Routes the write through the service-role client for the same reason
 * `lib/employees.ts`'s create/update/delete do (see that module's
 * docstring): INSERT's RETURNING needs the SELECT policy
 * (`departments:read`), which a caller granted only `departments:create`
 * may not separately hold. `requireCan` above already authorized this
 * specific write.
 */
export async function createDepartment(
  supabase: SupabaseClient,
  input: CreateDepartmentInput
): Promise<Department> {
  await requireCan(supabase, "create");

  const name = input.name.trim();
  if (!name) {
    throw new Error("กรุณากรอกชื่อแผนก");
  }

  const serviceRole = createServiceRoleSupabaseClient();
  const { data, error } = await serviceRole
    .from("departments")
    .insert({ name })
    .select(DEPARTMENT_COLUMNS)
    .single();

  if (error) {
    if (error.code === "23505") {
      throw new Error("มีแผนกชื่อนี้อยู่แล้ว");
    }
    throw new Error(error.message);
  }

  return { ...(data as Omit<Department, "positions">), positions: [] };
}

export async function createDepartmentPosition(
  supabase: SupabaseClient,
  input: { departmentId: string; name: string }
): Promise<DepartmentPosition> {
  await requireCan(supabase, "create");
  const name = input.name.trim();
  if (!input.departmentId) throw new Error("กรุณาเลือกแผนก");
  if (!name) throw new Error("กรุณากรอกชื่อตำแหน่ง");

  const serviceRole = createServiceRoleSupabaseClient();
  const { data, error } = await serviceRole
    .from("department_positions")
    .insert({ department_id: input.departmentId, name })
    .select(POSITION_COLUMNS)
    .single();

  if (error) {
    if (error.code === "23505") throw new Error("มีตำแหน่งนี้ในแผนกแล้ว");
    if (error.code === "23503") throw new Error("ไม่พบแผนกที่เลือก");
    throw new Error(error.message);
  }
  return data as DepartmentPosition;
}

/** Foreign-key restriction prevents deleting a position referenced by an employment. */
export async function deleteDepartmentPosition(supabase: SupabaseClient, id: string): Promise<void> {
  await requireCan(supabase, "delete");
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) {
    throw new Error("ไม่พบตำแหน่งที่เลือก");
  }
  const { data, error } = await createServiceRoleSupabaseClient()
    .from("department_positions").delete().eq("id", id).select("id").maybeSingle();
  if (error) {
    if (error.code === "23503") {
      throw new Error("ไม่สามารถลบตำแหน่งได้ เนื่องจากมีข้อมูลพนักงานอ้างอิงตำแหน่งนี้ กรุณาเปลี่ยนตำแหน่งของพนักงานก่อน");
    }
    throw new Error(error.message);
  }
  if (!data) throw new Error("ไม่พบตำแหน่งที่เลือก หรือตำแหน่งถูกลบไปแล้ว");
}
