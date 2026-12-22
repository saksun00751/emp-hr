import type { SupabaseClient } from "@supabase/supabase-js";
import { signedAvatarUrls } from "./avatar-storage";
import { requirePermission, type Action } from "./permissions";
import { createServiceRoleSupabaseClient } from "./supabase/admin";
import {
  hashAppPassword,
  normalizePhoneToUsername,
  validateAppPassword,
} from "./employee-credentials";
import { validateEmployeeName } from "./employee-input-validation";
import { getAssignedVehicleForEmployee, type Vehicle } from "./vehicles";

export { PermissionDeniedError } from "./permissions";

/**
 * Employee CRUD over the full HR data model (migration
 * 20260915083000_people_departments_employments.sql): a `people` row
 * (personal identity — name, contact, address, date of birth, nationality,
 * an encrypted identity document) joined to its current `employments` row
 * (job identity — employee code, department, position, dates, status) and
 * optionally one primary `emergency_contacts` row. `employees` (the
 * original name/position/email/phone/start_date-only table) has been
 * retired — see migration 20260917101000_retire_legacy_employees_table.sql.
 *
 * Same two-layer enforcement as before `requirePermission` here (the
 * "employees" resource still covers Person/Employment/emergency-contact
 * data, per that migration's comment), `people_select` /
 * `employments_access` RLS as the second gate on the caller's own client.
 * Writes route through the service-role client for the same
 * SELECT-visibility-on-RETURNING reason documented below.
 *
 * The identity document number is never read back in plaintext here — see
 * `encryptIdentityDocument` — an Owner/Admin editing a record must retype
 * it to change it; leaving the field blank keeps whatever is already
 * stored.
 */
function requireCan(supabase: SupabaseClient, action: Action) {
  return requirePermission(supabase, "employees", action);
}

export const EMPLOYMENT_STATUSES = [
  "probation",
  "active",
  "suspended",
  "terminated",
] as const;

export const EMPLOYEE_PREFIXES = ["นาย", "นาง", "นางสาว"] as const;
export type EmploymentStatus = (typeof EMPLOYMENT_STATUSES)[number];

export const EMPLOYMENT_STATUS_LABELS: Record<EmploymentStatus, string> = {
  probation: "ทดลองงาน",
  active: "ทำงานอยู่",
  suspended: "พักงาน",
  terminated: "พ้นสภาพ",
};

export interface Employee {
  id: string;
  employmentId: string;
  employeeCode: string;
  prefix: string | null;
  firstName: string;
  lastName: string;
  nickname: string | null;
  name: string;
  /** Signed URL of the profile photo; filled by `listEmployees` only. */
  avatarUrl: string | null;
  position: string;
  positionId: string | null;
  departmentId: string | null;
  departmentName: string | null;
  email: string | null;
  phone: string | null;
  addressHouseNumber: string | null;
  addressRoad: string | null;
  addressSoi: string | null;
  addressTambon: string | null;
  addressAmphoe: string | null;
  addressProvince: string | null;
  addressPostalCode: string | null;
  dateOfBirth: string | null;
  nationality: string | null;
  identityDocumentType: "thai_id" | "passport" | null;
  hasIdentityDocument: boolean;
  startDate: string | null;
  probationEndDate: string | null;
  status: EmploymentStatus;
  effectiveDate: string | null;
  statusReason: string | null;
  emergencyContactName: string | null;
  emergencyContactRelationship: string | null;
  emergencyContactPhone: string | null;
  /** Employee App Credential (ADR-0004) — the External App's login username, normalized from `phone`. */
  appUsername: string | null;
  appMustChangePassword: boolean;
  /** Read-only (CONTEXT.md: Vehicle Assignment) — reassignment happens from the Vehicle's own screen, not here. */
  assignedVehicle: Pick<Vehicle, "id" | "brand" | "model" | "licensePlate"> | null;
}

const EMPLOYMENT_SELECT = `
  id, employee_code, position, position_id, start_date, probation_end_date, status,
  effective_date, status_reason, person_id, department_id,
  departments ( id, name ),
  selected_position:department_positions!employments_position_id_fkey ( id, name ),
  people (
    id, prefix, first_name, last_name, nickname, personal_email,
    personal_phone, address_house_number, address_road, address_soi,
    address_tambon, address_amphoe,
    address_province, address_postal_code, date_of_birth, nationality,
    identity_document_type, identity_document_ciphertext,
    app_username, app_must_change_password, avatar_path,
    emergency_contacts ( name, relationship, phone, is_primary )
  )
`;

interface EmploymentRow {
  id: string;
  employee_code: string;
  position: string;
  position_id: string | null;
  start_date: string | null;
  probation_end_date: string | null;
  status: EmploymentStatus;
  effective_date: string | null;
  status_reason: string | null;
  person_id: string;
  department_id: string | null;
  departments: { id: string; name: string } | null;
  selected_position: { id: string; name: string } | null;
  people: {
    id: string;
    prefix: string | null;
    first_name: string;
    last_name: string;
    nickname: string | null;
    personal_email: string | null;
    personal_phone: string | null;
    address_house_number: string | null;
    address_road: string | null;
    address_soi: string | null;
    address_tambon: string | null;
    address_amphoe: string | null;
    address_province: string | null;
    address_postal_code: string | null;
    date_of_birth: string | null;
    nationality: string | null;
    identity_document_type: "thai_id" | "passport" | null;
    identity_document_ciphertext: string | null;
    app_username: string | null;
    app_must_change_password: boolean;
    avatar_path: string | null;
    emergency_contacts: {
      name: string;
      relationship: string | null;
      phone: string;
      is_primary: boolean;
    }[];
  } | null;
}

function toEmployee(
  row: EmploymentRow,
  assignedVehicle: Employee["assignedVehicle"] = null,
  avatarUrl: string | null = null
): Employee {
  const person = row.people;
  const primaryContact = person?.emergency_contacts?.find((c) => c.is_primary) ?? null;
  const firstName = person?.first_name ?? "";
  const lastName = person?.last_name ?? "";

  return {
    id: row.person_id,
    employmentId: row.id,
    employeeCode: row.employee_code,
    prefix: person?.prefix ?? null,
    firstName,
    lastName,
    nickname: person?.nickname ?? null,
    name: `${person?.prefix ?? ""}${firstName} ${lastName}`.trim(),
    avatarUrl,
    position: row.selected_position?.name ?? row.position,
    positionId: row.position_id,
    departmentId: row.department_id,
    departmentName: row.departments?.name ?? null,
    email: person?.personal_email ?? null,
    phone: person?.personal_phone ?? null,
    addressHouseNumber: person?.address_house_number ?? null,
    addressRoad: person?.address_road ?? null,
    addressSoi: person?.address_soi ?? null,
    addressTambon: person?.address_tambon ?? null,
    addressAmphoe: person?.address_amphoe ?? null,
    addressProvince: person?.address_province ?? null,
    addressPostalCode: person?.address_postal_code ?? null,
    dateOfBirth: person?.date_of_birth ?? null,
    nationality: person?.nationality ?? null,
    identityDocumentType: person?.identity_document_type ?? null,
    hasIdentityDocument: Boolean(person?.identity_document_ciphertext),
    startDate: row.start_date,
    probationEndDate: row.probation_end_date,
    status: row.status,
    effectiveDate: row.effective_date,
    statusReason: row.status_reason,
    emergencyContactName: primaryContact?.name ?? null,
    emergencyContactRelationship: primaryContact?.relationship ?? null,
    emergencyContactPhone: primaryContact?.phone ?? null,
    appUsername: person?.app_username ?? null,
    appMustChangePassword: person?.app_must_change_password ?? true,
    assignedVehicle,
  };
}

export interface EmployeePersonInput {
  prefix?: string | null;
  firstName: string;
  lastName: string;
  nickname?: string | null;
  email?: string | null;
  phone?: string | null;
  addressHouseNumber?: string | null;
  addressRoad?: string | null;
  addressSoi?: string | null;
  addressTambon?: string | null;
  addressAmphoe?: string | null;
  addressProvince?: string | null;
  addressPostalCode?: string | null;
  dateOfBirth?: string | null;
  nationality?: string | null;
  /** Plaintext — encrypted before being written; omit/blank to leave unchanged on update. */
  identityDocumentType?: "thai_id" | "passport" | null;
  identityDocumentNumber?: string | null;
  /**
   * Plaintext Employee App Credential password (ADR-0004) — required when
   * creating an Employee (`createEmployee`); ignored on `updateEmployee`,
   * which never touches the password (see `resetEmployeeAppPassword`).
   */
  appPassword?: string | null;
}

export interface EmployeeEmploymentInput {
  /** Legacy import path; interactive forms use positionId. */
  position?: string;
  positionId?: string | null;
  departmentId?: string | null;
  startDate: string;
  probationEndDate?: string | null;
  status?: EmploymentStatus;
  effectiveDate?: string | null;
  statusReason?: string | null;
}

export interface EmployeeEmergencyContactInput {
  name?: string | null;
  relationship?: string | null;
  phone?: string | null;
  email?: string | null;
}

export interface CreateEmployeeInput {
  person: EmployeePersonInput;
  employment: EmployeeEmploymentInput;
  emergencyContact?: EmployeeEmergencyContactInput;
}

export type UpdateEmployeeInput = CreateEmployeeInput;

/**
 * Encrypts + hashes an identity document number through the caller's own
 * client (the `encrypt_identity_document`/`hash_identity_document`
 * Postgres functions are `security definer` but still re-check the
 * caller's own `employees` grant via `auth.uid()` — see migration
 * 20260917100000_identity_document_encryption.sql — so this must run
 * before switching to the service-role client for the actual write).
 */
async function encryptIdentityDocument(
  supabase: SupabaseClient,
  plain: string
): Promise<{ ciphertext: string; hash: string }> {
  const [{ data: ciphertext, error: encryptError }, { data: hash, error: hashError }] =
    await Promise.all([
      supabase.rpc("encrypt_identity_document", { plain }),
      supabase.rpc("hash_identity_document", { plain }),
    ]);

  if (encryptError || !ciphertext) {
    throw new Error(encryptError?.message ?? "ไม่สามารถเข้ารหัสเลขเอกสารประจำตัวได้");
  }
  if (hashError || !hash) {
    throw new Error(hashError?.message ?? "ไม่สามารถประมวลผลเลขเอกสารประจำตัวได้");
  }

  return { ciphertext, hash };
}

function requirePersonFields(person: EmployeePersonInput) {
  const firstName = validateEmployeeName(person.firstName, "ชื่อ");
  const lastName = validateEmployeeName(person.lastName, "นามสกุล");
  if (
    person.prefix &&
    !EMPLOYEE_PREFIXES.includes(person.prefix as (typeof EMPLOYEE_PREFIXES)[number])
  ) {
    throw new Error("กรุณาเลือกคำนำหน้า นาย นาง หรือนางสาว");
  }
  return { firstName, lastName };
}

/**
 * Every Employee must have an App Credential from the moment they're
 * created (per the grill's Q9 decision) — normalizes `person.phone` into
 * the App Credential username and hashes `person.appPassword`. Not reused
 * on `updateEmployee`: an existing Employee's password is only ever
 * changed via `resetEmployeeAppPassword`, never as a side effect of
 * editing their other details.
 */
async function requireAppCredentialForCreate(
  person: EmployeePersonInput
): Promise<{ username: string; passwordHash: string }> {
  const username = normalizePhoneToUsername(person.phone ?? "");
  const password = validateAppPassword(person.appPassword ?? "");
  const passwordHash = await hashAppPassword(password);
  return { username, passwordHash };
}

async function requireEmploymentFields(employment: EmployeeEmploymentInput) {
  const legacyPosition = employment.position?.trim();
  if (!employment.departmentId && !employment.positionId && legacyPosition) {
    if (!employment.startDate) throw new Error("กรุณากรอกวันที่เริ่มงาน");
    return { position: legacyPosition, positionId: null };
  }
  if (!employment.departmentId) throw new Error("กรุณาเลือกแผนก");
  if (!employment.positionId) throw new Error("กรุณาเลือกตำแหน่ง");
  if (!employment.startDate) {
    throw new Error("กรุณากรอกวันที่เริ่มงาน");
  }
  const serviceRole = createServiceRoleSupabaseClient();
  const { data, error } = await serviceRole
    .from("department_positions")
    .select("id, name, department_id")
    .eq("id", employment.positionId)
    .eq("department_id", employment.departmentId)
    .eq("is_active", true)
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) throw new Error("ตำแหน่งที่เลือกไม่อยู่ในแผนกนี้");
  return { position: data.name, positionId: data.id };
}

/** Creates a new Employee (Person + Employment [+ emergency contact]). Requires `employees:create`. */
export async function createEmployee(
  supabase: SupabaseClient,
  input: CreateEmployeeInput
): Promise<Employee> {
  await requireCan(supabase, "create");

  const { firstName, lastName } = requirePersonFields(input.person);
  const { position, positionId } = await requireEmploymentFields(input.employment);
  const { username: appUsername, passwordHash: appPasswordHash } =
    await requireAppCredentialForCreate(input.person);

  let identityDocument: { ciphertext: string; hash: string } | null = null;
  if (input.person.identityDocumentNumber?.trim()) {
    identityDocument = await encryptIdentityDocument(
      supabase,
      input.person.identityDocumentNumber.trim()
    );
  }

  // Service-role client: writes need the SELECT policy on RETURNING (see
  // module docstring) — `requireCan` above already authorized this write.
  const serviceRole = createServiceRoleSupabaseClient();

  const { data: person, error: personError } = await serviceRole
    .from("people")
    .insert({
      prefix: input.person.prefix ?? null,
      first_name: firstName,
      last_name: lastName,
      nickname: input.person.nickname ?? null,
      personal_email: input.person.email ?? null,
      personal_phone: input.person.phone ?? null,
      address_house_number: input.person.addressHouseNumber ?? null,
      address_road: input.person.addressRoad ?? null,
      address_soi: input.person.addressSoi ?? null,
      address_tambon: input.person.addressTambon ?? null,
      address_amphoe: input.person.addressAmphoe ?? null,
      address_province: input.person.addressProvince ?? null,
      address_postal_code: input.person.addressPostalCode ?? null,
      date_of_birth: input.person.dateOfBirth ?? null,
      nationality: input.person.nationality ?? null,
      identity_document_type: input.person.identityDocumentType ?? null,
      identity_document_ciphertext: identityDocument?.ciphertext ?? null,
      identity_document_hash: identityDocument?.hash ?? null,
      app_username: appUsername,
      app_password_hash: appPasswordHash,
      app_must_change_password: true,
    })
    .select("id")
    .single();

  if (personError || !person) {
    if (personError?.code === "23505") {
      throw new Error("เบอร์โทรศัพท์นี้ถูกใช้เป็นชื่อผู้ใช้แล้ว");
    }
    throw new Error(personError?.message ?? "ไม่สามารถสร้างข้อมูลพนักงานได้");
  }

  const { error: employmentError } = await serviceRole.from("employments").insert({
    person_id: person.id,
    department_id: input.employment.departmentId ?? null,
    position_id: positionId,
    position,
    start_date: input.employment.startDate,
    probation_end_date: input.employment.probationEndDate ?? null,
    status: input.employment.status ?? "probation",
    effective_date: input.employment.effectiveDate ?? null,
    status_reason: input.employment.statusReason ?? null,
  });

  if (employmentError) {
    throw new Error(employmentError.message);
  }

  if (input.emergencyContact?.name?.trim() && input.emergencyContact.phone?.trim()) {
    const { error: contactError } = await serviceRole.from("emergency_contacts").insert({
      person_id: person.id,
      name: input.emergencyContact.name.trim(),
      relationship: input.emergencyContact.relationship ?? null,
      phone: input.emergencyContact.phone.trim(),
      is_primary: true,
    });

    if (contactError) {
      throw new Error(contactError.message);
    }
  }

  const created = await getEmployee(supabase, person.id);
  if (!created) {
    throw new Error("สร้างข้อมูลพนักงานแล้ว แต่ไม่สามารถอ่านข้อมูลกลับมาแสดงได้");
  }
  return created;
}

/** Lists every Employee (Person + current Employment). Requires `employees:read`. */
export async function listEmployees(supabase: SupabaseClient): Promise<Employee[]> {
  await requireCan(supabase, "read");

  const { data, error } = await supabase
    .from("employments")
    .select(EMPLOYMENT_SELECT)
    .order("created_at", { ascending: true });

  if (error) {
    throw new Error(error.message);
  }

  const rows = (data ?? []) as unknown as EmploymentRow[];
  const assignedVehicles = await Promise.all(
    rows.map((row) => getAssignedVehicleForEmployee(supabase, row.person_id))
  );
  const avatarUrls = await signedAvatarUrls(rows.map((row) => row.people?.avatar_path));
  return rows.map((row, index) =>
    toEmployee(row, assignedVehicles[index], avatarUrls.get(row.people?.avatar_path ?? "") ?? null)
  );
}

/** Reads a single Employee by Person id. Requires `employees:read`. */
export async function getEmployee(
  supabase: SupabaseClient,
  personId: string
): Promise<Employee | null> {
  await requireCan(supabase, "read");

  const { data, error } = await supabase
    .from("employments")
    .select(EMPLOYMENT_SELECT)
    .eq("person_id", personId)
    .maybeSingle();

  if (error) {
    throw new Error(error.message);
  }

  if (!data) {
    return null;
  }

  const row = data as unknown as EmploymentRow;
  const assignedVehicle = await getAssignedVehicleForEmployee(supabase, row.person_id);
  return toEmployee(row, assignedVehicle);
}

/**
 * Updates an Employee's Person + Employment [+ emergency contact].
 * Requires `employees:update`. Leaving `identityDocumentNumber` blank
 * keeps whatever document is already on file — it is never round-tripped
 * back to the client to be re-submitted.
 */
export async function updateEmployee(
  supabase: SupabaseClient,
  personId: string,
  employmentId: string,
  input: UpdateEmployeeInput
): Promise<Employee> {
  await requireCan(supabase, "update");

  const { firstName, lastName } = requirePersonFields(input.person);
  const { position, positionId } = await requireEmploymentFields(input.employment);

  let identityDocument: { ciphertext: string; hash: string } | null = null;
  if (input.person.identityDocumentNumber?.trim()) {
    identityDocument = await encryptIdentityDocument(
      supabase,
      input.person.identityDocumentNumber.trim()
    );
  }

  const serviceRole = createServiceRoleSupabaseClient();

  const personPatch: Record<string, unknown> = {
    prefix: input.person.prefix ?? null,
    first_name: firstName,
    last_name: lastName,
    nickname: input.person.nickname ?? null,
    personal_email: input.person.email ?? null,
    personal_phone: input.person.phone ?? null,
    address_house_number: input.person.addressHouseNumber ?? null,
    address_road: input.person.addressRoad ?? null,
    address_soi: input.person.addressSoi ?? null,
    address_tambon: input.person.addressTambon ?? null,
    address_amphoe: input.person.addressAmphoe ?? null,
    address_province: input.person.addressProvince ?? null,
    address_postal_code: input.person.addressPostalCode ?? null,
    date_of_birth: input.person.dateOfBirth ?? null,
    nationality: input.person.nationality ?? null,
    identity_document_type: input.person.identityDocumentType ?? null,
    updated_at: new Date().toISOString(),
  };
  if (identityDocument) {
    personPatch.identity_document_ciphertext = identityDocument.ciphertext;
    personPatch.identity_document_hash = identityDocument.hash;
  }
  if (input.person.phone?.trim()) {
    personPatch.app_username = normalizePhoneToUsername(input.person.phone);
  }

  const { error: personError } = await serviceRole
    .from("people")
    .update(personPatch)
    .eq("id", personId);

  if (personError) {
    if (personError.code === "23505") {
      throw new Error("เบอร์โทรศัพท์นี้ถูกใช้เป็นชื่อผู้ใช้แล้ว");
    }
    throw new Error(personError.message);
  }

  const { error: employmentError } = await serviceRole
    .from("employments")
    .update({
      department_id: input.employment.departmentId ?? null,
      position_id: positionId,
      position,
      start_date: input.employment.startDate,
      probation_end_date: input.employment.probationEndDate ?? null,
      status: input.employment.status ?? "probation",
      effective_date: input.employment.effectiveDate ?? null,
      status_reason: input.employment.statusReason ?? null,
      updated_at: new Date().toISOString(),
    })
    .eq("id", employmentId)
    .eq("person_id", personId);

  if (employmentError) {
    throw new Error(employmentError.message);
  }

  if (input.emergencyContact?.name?.trim() && input.emergencyContact.phone?.trim()) {
    // `emergency_contacts_one_primary` is a partial unique index (only
    // `where is_primary = true`), which `.upsert()`'s plain column-list
    // `onConflict` can't target — Postgres only matches ON CONFLICT
    // against a partial index when the conflict clause repeats its WHERE
    // predicate, which the JS client has no way to express. Find-then-
    // update-or-insert instead.
    const { data: existing, error: existingError } = await serviceRole
      .from("emergency_contacts")
      .select("id")
      .eq("person_id", personId)
      .eq("is_primary", true)
      .maybeSingle();

    if (existingError) {
      throw new Error(existingError.message);
    }

    const contactPatch = {
      name: input.emergencyContact.name.trim(),
      relationship: input.emergencyContact.relationship ?? null,
      phone: input.emergencyContact.phone.trim(),
    };

    const { error: contactError } = existing
      ? await serviceRole
          .from("emergency_contacts")
          .update(contactPatch)
          .eq("id", existing.id)
      : await serviceRole
          .from("emergency_contacts")
          .insert({ ...contactPatch, person_id: personId, is_primary: true });

    if (contactError) {
      throw new Error(contactError.message);
    }
  }

  const updated = await getEmployee(supabase, personId);
  if (!updated) {
    throw new Error("ไม่พบข้อมูลพนักงานนี้");
  }
  return updated;
}

/** Deletes an Employee (its Employment, then its Person record). Requires `employees:delete`. */
export async function deleteEmployee(
  supabase: SupabaseClient,
  personId: string,
  employmentId: string
): Promise<void> {
  await requireCan(supabase, "delete");

  const serviceRole = createServiceRoleSupabaseClient();

  const { error: employmentError } = await serviceRole
    .from("employments")
    .delete()
    .eq("id", employmentId)
    .eq("person_id", personId);

  if (employmentError) {
    throw new Error(employmentError.message);
  }

  const { error: personError } = await serviceRole
    .from("people")
    .delete()
    .eq("id", personId);

  if (personError) {
    throw new Error("ไม่พบข้อมูลพนักงานนี้");
  }
}

/**
 * Resets an Employee's App Credential password (ADR-0004) — always sets
 * `app_must_change_password` back to true, same policy as a fresh
 * creation. Gated on `employees:create`, not `employees:update`: per the
 * grill's Q11 decision, whoever can create an Employee (and so already
 * hands out their first password) can also reset it, rather than carving
 * out a separate permission for this.
 */
export async function resetEmployeeAppPassword(
  supabase: SupabaseClient,
  personId: string,
  newPassword: string
): Promise<{ appUsername: string | null }> {
  await requireCan(supabase, "create");

  const password = validateAppPassword(newPassword);
  const passwordHash = await hashAppPassword(password);

  const serviceRole = createServiceRoleSupabaseClient();
  const { data, error } = await serviceRole
    .from("people")
    .update({
      app_password_hash: passwordHash,
      app_must_change_password: true,
      updated_at: new Date().toISOString(),
    })
    .eq("id", personId)
    .select("app_username")
    .single();

  if (error || !data) {
    throw new Error(error?.message ?? "ไม่พบข้อมูลพนักงานนี้");
  }

  return { appUsername: data.app_username };
}
