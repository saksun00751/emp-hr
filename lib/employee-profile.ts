import { createServiceRoleSupabaseClient } from "./supabase/admin";
import { EMPLOYMENT_STATUS_LABELS, type EmploymentStatus } from "./employees";
import { uploadAvatarFile } from "./avatar-storage";

/**
 * Employee's own profile, viewed and self-edited through the Employee App
 * API. Always keyed by a `person_id` that came from a verified Employee
 * App Access Token (`lib/employee-app-auth.ts`'s `requireEmployeeApp`),
 * never trusted from the request body, same posture as
 * lib/attendance.ts/lib/leave.ts/lib/payslips.ts.
 *
 * `updateSelfEditable`'s input type is the enforcement mechanism for
 * "every other field is rejected even if submitted": address, emergency
 * contact, and avatar are the only fields it can accept at the type level,
 * and the database write only ever touches those columns — name,
 * position, department, employment status, and the Employee App Credential
 * phone/username are never read from this input, let alone written.
 */

export type EmployeeProfileValidationCode =
  | "invalid_emergency_contact_name"
  | "invalid_emergency_contact_phone"
  | "invalid_avatar";

/** Same `.code` shape as `AttendanceError`/`LeaveError`/`EmployeeAuthError`; `.field` additionally names which form field a client should highlight. */
export class EmployeeProfileValidationError extends Error {
  constructor(
    public readonly code: EmployeeProfileValidationCode,
    public readonly field: string,
    message: string
  ) {
    super(message);
    this.name = "EmployeeProfileValidationError";
  }
}

export interface EmergencyContact {
  name: string;
  relationship: string | null;
  phone: string;
  email: string | null;
}

export interface EmployeeProfile {
  name: string;
  position: string;
  departmentName: string | null;
  status: EmploymentStatus;
  statusLabel: string;
  phone: string | null;
  addressHouseNumber: string | null;
  addressRoad: string | null;
  addressSoi: string | null;
  addressTambon: string | null;
  addressAmphoe: string | null;
  addressProvince: string | null;
  addressPostalCode: string | null;
  emergencyContact: EmergencyContact | null;
  avatarUrl: string | null;
}

const PROFILE_SELECT = `
  position, status,
  departments ( name ),
  people (
    first_name, last_name, personal_phone, avatar_path,
    address_house_number, address_road, address_soi,
    address_tambon, address_amphoe, address_province, address_postal_code,
    emergency_contacts ( name, relationship, phone, email, is_primary )
  )
`;

interface ProfileRow {
  position: string;
  status: EmploymentStatus;
  departments: { name: string } | { name: string }[] | null;
  people: {
    first_name: string;
    last_name: string;
    personal_phone: string | null;
    avatar_path: string | null;
    address_house_number: string | null;
    address_road: string | null;
    address_soi: string | null;
    address_tambon: string | null;
    address_amphoe: string | null;
    address_province: string | null;
    address_postal_code: string | null;
    emergency_contacts:
      | { name: string; relationship: string | null; phone: string; email: string | null; is_primary: boolean }[]
      | null;
  } | null;
}

async function resolveAvatarUrl(path: string | null): Promise<string | null> {
  if (!path) return null;
  const admin = createServiceRoleSupabaseClient();
  const { data, error } = await admin.storage.from("avatars").createSignedUrl(path, 60 * 60);
  if (error || !data) {
    throw new Error(error?.message ?? "ไม่สามารถสร้างลิงก์รูปโปรไฟล์ได้");
  }
  return data.signedUrl;
}

type EmergencyContactRow = { name: string; relationship: string | null; phone: string; email: string | null; is_primary: boolean };

function primaryEmergencyContact(contacts: EmergencyContactRow[] | null): EmergencyContact | null {
  const list = contacts ?? [];
  const primary = list.find((contact) => contact.is_primary) ?? list[0];
  if (!primary) return null;
  return {
    name: primary.name,
    relationship: primary.relationship,
    phone: primary.phone,
    email: primary.email,
  };
}

/** Returns `null` if no Employment exists for this `person_id` (shouldn't normally happen for a valid token). */
export async function getProfile(personId: string): Promise<EmployeeProfile | null> {
  const admin = createServiceRoleSupabaseClient();
  const { data, error } = await admin
    .from("employments")
    .select(PROFILE_SELECT)
    .eq("person_id", personId)
    .maybeSingle();

  if (error) {
    throw new Error(error.message);
  }
  if (!data || !data.people) {
    return null;
  }

  const row = data as unknown as ProfileRow;
  const person = row.people!;
  const department = Array.isArray(row.departments) ? row.departments[0] : row.departments;

  return {
    name: `${person.first_name} ${person.last_name}`,
    position: row.position,
    departmentName: department?.name ?? null,
    status: row.status,
    statusLabel: EMPLOYMENT_STATUS_LABELS[row.status],
    phone: person.personal_phone,
    addressHouseNumber: person.address_house_number,
    addressRoad: person.address_road,
    addressSoi: person.address_soi,
    addressTambon: person.address_tambon,
    addressAmphoe: person.address_amphoe,
    addressProvince: person.address_province,
    addressPostalCode: person.address_postal_code,
    emergencyContact: primaryEmergencyContact(person.emergency_contacts),
    avatarUrl: await resolveAvatarUrl(person.avatar_path),
  };
}

export interface UpdateSelfEditableInput {
  addressHouseNumber?: string | null;
  addressRoad?: string | null;
  addressSoi?: string | null;
  addressTambon?: string | null;
  addressAmphoe?: string | null;
  addressProvince?: string | null;
  addressPostalCode?: string | null;
  emergencyContact?: { name: string; relationship?: string | null; phone: string; email?: string | null } | null;
  avatarFile?: File | null;
}

/**
 * Updates only address, emergency contact, and avatar — the input type
 * itself is what makes every other field impossible to pass here; there
 * is no escape hatch for name/position/department/status/phone.
 */
export async function updateSelfEditable(
  personId: string,
  input: UpdateSelfEditableInput
): Promise<EmployeeProfile> {
  const admin = createServiceRoleSupabaseClient();

  if (input.emergencyContact) {
    const name = input.emergencyContact.name.trim();
    const phone = input.emergencyContact.phone.trim();
    if (!name) {
      throw new EmployeeProfileValidationError(
        "invalid_emergency_contact_name",
        "emergencyContactName",
        "กรุณากรอกชื่อผู้ติดต่อฉุกเฉิน"
      );
    }
    if (!phone) {
      throw new EmployeeProfileValidationError(
        "invalid_emergency_contact_phone",
        "emergencyContactPhone",
        "กรุณากรอกเบอร์โทรศัพท์ผู้ติดต่อฉุกเฉิน"
      );
    }

    const { data: existing, error: existingError } = await admin
      .from("emergency_contacts")
      .select("id")
      .eq("person_id", personId)
      .eq("is_primary", true)
      .maybeSingle();
    if (existingError) {
      throw new Error(existingError.message);
    }

    const contactRow = {
      person_id: personId,
      name,
      relationship: input.emergencyContact.relationship?.trim() || null,
      phone,
      email: input.emergencyContact.email?.trim() || null,
      is_primary: true,
    };

    const { error: writeError } = existing
      ? await admin.from("emergency_contacts").update(contactRow).eq("id", existing.id)
      : await admin.from("emergency_contacts").insert(contactRow);
    if (writeError) {
      throw new Error(writeError.message);
    }
  }

  const personPatch: Record<string, string | null> = {};
  if ("addressHouseNumber" in input) personPatch.address_house_number = input.addressHouseNumber ?? null;
  if ("addressRoad" in input) personPatch.address_road = input.addressRoad ?? null;
  if ("addressSoi" in input) personPatch.address_soi = input.addressSoi ?? null;
  if ("addressTambon" in input) personPatch.address_tambon = input.addressTambon ?? null;
  if ("addressAmphoe" in input) personPatch.address_amphoe = input.addressAmphoe ?? null;
  if ("addressProvince" in input) personPatch.address_province = input.addressProvince ?? null;
  if ("addressPostalCode" in input) personPatch.address_postal_code = input.addressPostalCode ?? null;

  let previousAvatarPath: string | null = null;
  if (input.avatarFile) {
    const { data: current } = await admin
      .from("people")
      .select("avatar_path")
      .eq("id", personId)
      .maybeSingle();
    previousAvatarPath = current?.avatar_path ?? null;

    try {
      personPatch.avatar_path = await uploadAvatarFile(personId, input.avatarFile);
    } catch (uploadError) {
      throw new EmployeeProfileValidationError(
        "invalid_avatar",
        "avatar",
        uploadError instanceof Error ? uploadError.message : "ไม่สามารถอัปโหลดรูปโปรไฟล์ได้"
      );
    }
  }

  if (Object.keys(personPatch).length > 0) {
    const { error } = await admin.from("people").update(personPatch).eq("id", personId);
    if (error) {
      throw new Error(error.message);
    }
  }

  // Only remove the previous avatar once the row is confirmed pointing at
  // the new one — deleting it any earlier risks avatar_path referencing a
  // file that no longer exists if the update above had failed instead.
  if (previousAvatarPath && personPatch.avatar_path && previousAvatarPath !== personPatch.avatar_path) {
    await admin.storage.from("avatars").remove([previousAvatarPath]);
  }

  const profile = await getProfile(personId);
  if (!profile) {
    throw new Error("ไม่พบข้อมูลพนักงาน");
  }
  return profile;
}
