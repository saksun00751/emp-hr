import { describe, expect, it } from "vitest";
import {
  EmployeeProfileValidationError,
  getProfile,
  updateSelfEditable,
} from "@/lib/employee-profile";
import { createServiceRoleSupabaseClient } from "@/lib/supabase/admin";

/**
 * Integration tests: Employee Profile service layer. Real local Supabase,
 * no mocking, same convention as tests/integration/employees.test.ts.
 */

async function seedEmployee(overrides: { departmentName?: string } = {}) {
  const admin = createServiceRoleSupabaseClient();

  let departmentId: string | null = null;
  if (overrides.departmentName) {
    const { data: department, error } = await admin
      .from("departments")
      .insert({ name: overrides.departmentName })
      .select("id")
      .single();
    if (error || !department) throw error ?? new Error("Failed to seed Department");
    departmentId = department.id as string;
  }

  const { data: person, error: personError } = await admin
    .from("people")
    .insert({
      first_name: "สมชาย",
      last_name: "ใจดี",
      personal_phone: "0812345678",
    })
    .select("id")
    .single();
  if (personError || !person) throw personError ?? new Error("Failed to seed Person");

  const { error: employmentError } = await admin.from("employments").insert({
    person_id: person.id,
    position: "พนักงานทดสอบ",
    department_id: departmentId,
    start_date: "2026-01-01",
    status: "active",
  });
  if (employmentError) throw employmentError;

  return person.id as string;
}

function makeImage(name = "avatar.jpg"): File {
  return new File([new Uint8Array([0xff, 0xd8, 0xff])], name, { type: "image/jpeg" });
}

describe("getProfile", () => {
  it("returns name, position, department, status, and phone", async () => {
    const personId = await seedEmployee({ departmentName: `แผนกทดสอบ ${crypto.randomUUID().slice(0, 8)}` });

    const profile = await getProfile(personId);

    expect(profile?.name).toBe("สมชาย ใจดี");
    expect(profile?.position).toBe("พนักงานทดสอบ");
    expect(profile?.departmentName).toEqual(expect.any(String));
    expect(profile?.status).toBe("active");
    expect(profile?.phone).toBe("0812345678");
  });

  it("returns null address/emergencyContact/avatarUrl when unset", async () => {
    const personId = await seedEmployee();

    const profile = await getProfile(personId);

    expect(profile?.addressHouseNumber).toBeNull();
    expect(profile?.emergencyContact).toBeNull();
    expect(profile?.avatarUrl).toBeNull();
  });

  it("returns null for a person_id with no Employment", async () => {
    await expect(getProfile(crypto.randomUUID())).resolves.toBeNull();
  });
});

describe("updateSelfEditable", () => {
  it("updates address fields", async () => {
    const personId = await seedEmployee();

    const profile = await updateSelfEditable(personId, {
      addressHouseNumber: "123",
      addressProvince: "กรุงเทพมหานคร",
    });

    expect(profile.addressHouseNumber).toBe("123");
    expect(profile.addressProvince).toBe("กรุงเทพมหานคร");
  });

  it("creates a new emergency contact when none exists", async () => {
    const personId = await seedEmployee();

    const profile = await updateSelfEditable(personId, {
      emergencyContact: { name: "แม่", phone: "0899999999", relationship: "มารดา" },
    });

    expect(profile.emergencyContact).toEqual({
      name: "แม่",
      relationship: "มารดา",
      phone: "0899999999",
      email: null,
    });
  });

  it("updates the existing primary emergency contact rather than duplicating it", async () => {
    const personId = await seedEmployee();
    await updateSelfEditable(personId, {
      emergencyContact: { name: "แม่", phone: "0899999999" },
    });

    const profile = await updateSelfEditable(personId, {
      emergencyContact: { name: "พ่อ", phone: "0888888888" },
    });

    expect(profile.emergencyContact?.name).toBe("พ่อ");

    const admin = createServiceRoleSupabaseClient();
    const { data } = await admin.from("emergency_contacts").select("id").eq("person_id", personId);
    expect(data).toHaveLength(1);
  });

  it("rejects an emergency contact with an empty name", async () => {
    const personId = await seedEmployee();

    await expect(
      updateSelfEditable(personId, { emergencyContact: { name: "  ", phone: "0899999999" } })
    ).rejects.toBeInstanceOf(EmployeeProfileValidationError);
  });

  it("rejects an emergency contact with an empty phone", async () => {
    const personId = await seedEmployee();

    await expect(
      updateSelfEditable(personId, { emergencyContact: { name: "แม่", phone: "" } })
    ).rejects.toMatchObject({ field: "emergencyContactPhone" });
  });

  it("uploads and replaces the avatar", async () => {
    const personId = await seedEmployee();

    const first = await updateSelfEditable(personId, { avatarFile: makeImage("one.jpg") });
    expect(first.avatarUrl).toMatch(/^https?:\/\//);

    const second = await updateSelfEditable(personId, { avatarFile: makeImage("two.jpg") });
    expect(second.avatarUrl).toMatch(/^https?:\/\//);
  });

  it("rejects a non-image avatar with a field-specific validation error, not an opaque failure", async () => {
    const personId = await seedEmployee();
    const notAnImage = new File([new Uint8Array([1, 2, 3])], "resume.pdf", { type: "application/pdf" });

    await expect(updateSelfEditable(personId, { avatarFile: notAnImage })).rejects.toMatchObject({
      code: "invalid_avatar",
      field: "avatar",
    });
  });

  it("leaves the previous avatar in place when the new upload is rejected", async () => {
    const personId = await seedEmployee();
    const uploaded = await updateSelfEditable(personId, { avatarFile: makeImage() });
    const notAnImage = new File([new Uint8Array([1, 2, 3])], "resume.pdf", { type: "application/pdf" });

    await expect(updateSelfEditable(personId, { avatarFile: notAnImage })).rejects.toBeInstanceOf(
      EmployeeProfileValidationError
    );

    expect(uploaded.avatarUrl).toEqual(expect.any(String));
    const profile = await getProfile(personId);
    expect(profile?.avatarUrl).toEqual(expect.any(String));
  });

  it("never changes name, position, department, status, or phone", async () => {
    const personId = await seedEmployee();
    const before = await getProfile(personId);

    await updateSelfEditable(personId, { addressHouseNumber: "999" });

    const after = await getProfile(personId);
    expect(after?.name).toBe(before?.name);
    expect(after?.position).toBe(before?.position);
    expect(after?.departmentName).toBe(before?.departmentName);
    expect(after?.status).toBe(before?.status);
    expect(after?.phone).toBe(before?.phone);
  });
});
