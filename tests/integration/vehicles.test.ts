import { describe, expect, it } from "vitest";
import {
  assignVehicle,
  createVehicle,
  getAssignedVehicleForEmployee,
  getVehicle,
  listVehicles,
  retireVehicle,
  unassignVehicle,
  updateVehicle,
  type CreateVehicleInput,
} from "@/lib/vehicles";
import { PermissionDeniedError, setPermissionGrant } from "@/lib/permissions";
import { signInWithUsername, usernameToSyntheticEmail } from "@/lib/auth";
import { createServiceRoleSupabaseClient } from "@/lib/supabase/admin";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { seedCatalog } from "./vehicle-catalog-helpers";

/**
 * Company Vehicles spec (.scratch/company-vehicles/spec.md): integration
 * tests for lib/vehicles.ts against a real local Supabase instance, no
 * mocking — same pattern as tests/integration/employees.test.ts.
 * Prerequisite: `supabase start`.
 */

function uniqueUsername(prefix: string) {
  return `${prefix}-${crypto.randomUUID().slice(0, 8)}`;
}

function uniquePlate(prefix: string) {
  return `${prefix}-${crypto.randomUUID().slice(0, 8)}`;
}

async function seedOwner(username: string, password: string) {
  const admin = createServiceRoleSupabaseClient();
  const email = usernameToSyntheticEmail(username);
  const { data: userData, error: createUserError } = await admin.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
  });
  if (createUserError || !userData.user) throw createUserError ?? new Error("Failed to create test Owner");
  const { error: profileError } = await admin.from("profiles").insert({
    id: userData.user.id,
    username,
    role: "owner",
  });
  if (profileError) throw profileError;
  return userData.user.id;
}

async function seedAdmin(username: string, password: string) {
  const admin = createServiceRoleSupabaseClient();
  const email = usernameToSyntheticEmail(username);
  const { data: userData, error: createUserError } = await admin.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
  });
  if (createUserError || !userData.user) throw createUserError ?? new Error("Failed to create test Admin");
  const { error: profileError } = await admin.from("profiles").insert({
    id: userData.user.id,
    username,
    role: "admin",
  });
  if (profileError) throw profileError;
  return userData.user.id;
}

async function signInAs(username: string, password: string) {
  const supabase = createServerSupabaseClient();
  await signInWithUsername(username, password, supabase);
  return supabase;
}

async function seedPerson(firstName: string, lastName: string) {
  const admin = createServiceRoleSupabaseClient();
  const { data, error } = await admin
    .from("people")
    .insert({ first_name: firstName, last_name: lastName })
    .select("id")
    .single();
  if (error || !data) throw error ?? new Error("Failed to seed test Person");
  return data.id as string;
}

async function minimalInput(
  overrides: { brand?: string; model?: string; licensePlate?: string } = {}
): Promise<CreateVehicleInput> {
  const catalog = await seedCatalog({
    brandName: overrides.brand ?? "Toyota",
    modelName: overrides.model ?? "Hilux",
  });
  return {
    brandId: catalog.brandId,
    modelId: catalog.modelId,
    typeId: catalog.typeId,
    licensePlate: overrides.licensePlate ?? uniquePlate("กก"),
    taxExpiryDate: "2027-01-01",
    insuranceExpiryDate: "2027-01-01",
  };
}

async function ownerClient() {
  const username = uniqueUsername("owner");
  const password = "Owner-Password-1";
  await seedOwner(username, password);
  return signInAs(username, password);
}

describe("createVehicle", () => {
  it("lets an Owner create a Vehicle", async () => {
    const owner = await ownerClient();
    const vehicle = await createVehicle(owner, await minimalInput({ brand: "Isuzu", model: "D-Max" }));
    expect(vehicle.brand).toBe("Isuzu");
    expect(vehicle.model).toBe("D-Max");
    expect(vehicle.isActive).toBe(true);
    expect(vehicle.assignedEmployeeId).toBeNull();
  });

  it("lets an Admin granted vehicles:create create a Vehicle", async () => {
    const owner = await ownerClient();
    const adminUsername = uniqueUsername("creator");
    const adminPassword = "Creator-Password-1";
    const adminId = await seedAdmin(adminUsername, adminPassword);
    await setPermissionGrant(owner, adminId, "vehicles", "create", true);
    await setPermissionGrant(owner, adminId, "vehicles", "read", true);

    const admin = await signInAs(adminUsername, adminPassword);
    const vehicle = await createVehicle(admin, await minimalInput());
    expect(vehicle.brand).toBe("Toyota");
  });

  it("denies an Admin without vehicles:create, both in service and via RLS", async () => {
    const adminUsername = uniqueUsername("nocreate");
    const adminPassword = "NoCreate-Password-1";
    await seedAdmin(adminUsername, adminPassword);
    const admin = await signInAs(adminUsername, adminPassword);

    await expect(createVehicle(admin, await minimalInput())).rejects.toThrow(PermissionDeniedError);

    const { data } = await admin.from("vehicles").insert({
      brand: "Should",
      model: "NotExist",
      license_plate: uniquePlate("xx"),
      vehicle_type: "sedan",
    }).select();
    expect(data ?? []).toHaveLength(0);
  });

  it("rejects a license plate already used by another active Vehicle", async () => {
    const owner = await ownerClient();
    const plate = uniquePlate("ขข");
    await createVehicle(owner, await minimalInput({ licensePlate: plate }));

    await expect(
      createVehicle(owner, await minimalInput({ licensePlate: plate }))
    ).rejects.toThrow("ทะเบียนรถนี้ถูกใช้งานอยู่แล้ว");
  });

  it("allows reusing a license plate freed by retiring the Vehicle that held it", async () => {
    const owner = await ownerClient();
    const plate = uniquePlate("คค");
    const first = await createVehicle(owner, await minimalInput({ licensePlate: plate }));
    await retireVehicle(owner, first.id);

    const second = await createVehicle(owner, await minimalInput({ licensePlate: plate }));
    expect(second.licensePlate.toLowerCase()).toBe(plate.toLowerCase());
  });
});

describe("listVehicles / getVehicle", () => {
  it("lets an Owner list and read a single Vehicle, excluding retired ones from the list", async () => {
    const owner = await ownerClient();
    const active = await createVehicle(owner, await minimalInput({ brand: "Active" }));
    const retired = await createVehicle(owner, await minimalInput({ brand: "Retired" }));
    await retireVehicle(owner, retired.id);

    const vehicles = await listVehicles(owner);
    expect(vehicles.some((v) => v.id === active.id)).toBe(true);
    expect(vehicles.some((v) => v.id === retired.id)).toBe(false);

    const single = await getVehicle(owner, active.id);
    expect(single?.brand).toBe("Active");
  });

  it("denies an Admin without vehicles:read, both in service and via RLS", async () => {
    const owner = await ownerClient();
    const vehicle = await createVehicle(owner, await minimalInput());

    const adminUsername = uniqueUsername("noread");
    const adminPassword = "NoRead-Password-1";
    await seedAdmin(adminUsername, adminPassword);
    const admin = await signInAs(adminUsername, adminPassword);

    await expect(listVehicles(admin)).rejects.toThrow(PermissionDeniedError);
    await expect(getVehicle(admin, vehicle.id)).rejects.toThrow(PermissionDeniedError);

    const { data } = await admin.from("vehicles").select("id").eq("id", vehicle.id);
    expect(data ?? []).toHaveLength(0);
  });
});

describe("updateVehicle", () => {
  it("lets an Owner update a Vehicle's details", async () => {
    const owner = await ownerClient();
    const vehicle = await createVehicle(owner, await minimalInput({ brand: "Before" }));
    const updated = await updateVehicle(owner, vehicle.id, await minimalInput({ brand: "After", licensePlate: vehicle.licensePlate }));
    expect(updated.brand).toBe("After");
  });

  it("denies an Admin without vehicles:update, both in service and via RLS", async () => {
    const owner = await ownerClient();
    const vehicle = await createVehicle(owner, await minimalInput({ brand: "Protected" }));

    const adminUsername = uniqueUsername("noupdate");
    const adminPassword = "NoUpdate-Password-1";
    await seedAdmin(adminUsername, adminPassword);
    const admin = await signInAs(adminUsername, adminPassword);

    await expect(
      updateVehicle(admin, vehicle.id, await minimalInput({ brand: "Attacker", licensePlate: vehicle.licensePlate }))
    ).rejects.toThrow(PermissionDeniedError);

    const { data } = await admin.from("vehicles").update({ brand: "Attacker" }).eq("id", vehicle.id).select();
    expect(data ?? []).toHaveLength(0);
  });
});

describe("retireVehicle", () => {
  it("denies an Admin without vehicles:delete", async () => {
    const owner = await ownerClient();
    const vehicle = await createVehicle(owner, await minimalInput());

    const adminUsername = uniqueUsername("nodelete");
    const adminPassword = "NoDelete-Password-1";
    await seedAdmin(adminUsername, adminPassword);
    const admin = await signInAs(adminUsername, adminPassword);

    await expect(retireVehicle(admin, vehicle.id)).rejects.toThrow(PermissionDeniedError);
  });

  it("blocks retiring a Vehicle that is still assigned to an Employee", async () => {
    const owner = await ownerClient();
    const vehicle = await createVehicle(owner, await minimalInput());
    const personId = await seedPerson("Assigned", "Driver");
    await assignVehicle(owner, vehicle.id, personId);

    await expect(retireVehicle(owner, vehicle.id)).rejects.toThrow(
      "กรุณาเลิกผูกพนักงานก่อนปลดระวางรถคันนี้"
    );
  });

  it("allows retiring once unassigned", async () => {
    const owner = await ownerClient();
    const vehicle = await createVehicle(owner, await minimalInput());
    const personId = await seedPerson("WasAssigned", "Driver");
    await assignVehicle(owner, vehicle.id, personId);
    await unassignVehicle(owner, vehicle.id);

    await retireVehicle(owner, vehicle.id);
    const vehicles = await listVehicles(owner);
    expect(vehicles.some((v) => v.id === vehicle.id)).toBe(false);
  });
});

describe("assignVehicle / unassignVehicle", () => {
  it("assigns a Vehicle to an Employee", async () => {
    const owner = await ownerClient();
    const vehicle = await createVehicle(owner, await minimalInput());
    const personId = await seedPerson("New", "Driver");

    const assigned = await assignVehicle(owner, vehicle.id, personId);
    expect(assigned.assignedEmployeeId).toBe(personId);
  });

  it("reassigns a Vehicle directly from one Employee to another in a single call", async () => {
    const owner = await ownerClient();
    const vehicle = await createVehicle(owner, await minimalInput());
    const firstPerson = await seedPerson("First", "Driver");
    const secondPerson = await seedPerson("Second", "Driver");

    await assignVehicle(owner, vehicle.id, firstPerson);
    const reassigned = await assignVehicle(owner, vehicle.id, secondPerson);
    expect(reassigned.assignedEmployeeId).toBe(secondPerson);
  });

  it("unassigns a Vehicle, leaving it available", async () => {
    const owner = await ownerClient();
    const vehicle = await createVehicle(owner, await minimalInput());
    const personId = await seedPerson("ToUnassign", "Driver");
    await assignVehicle(owner, vehicle.id, personId);

    const unassigned = await unassignVehicle(owner, vehicle.id);
    expect(unassigned.assignedEmployeeId).toBeNull();
  });

  it("rejects assigning an Employee who already has a different Vehicle, without touching either assignment", async () => {
    const owner = await ownerClient();
    const vehicleA = await createVehicle(owner, await minimalInput({ brand: "VehicleA" }));
    const vehicleB = await createVehicle(owner, await minimalInput({ brand: "VehicleB" }));
    const personId = await seedPerson("DoubleBooked", "Driver");

    await assignVehicle(owner, vehicleA.id, personId);

    await expect(assignVehicle(owner, vehicleB.id, personId)).rejects.toThrow(
      "พนักงานคนนี้มีรถคันอื่นผูกอยู่แล้ว"
    );

    const stillA = await getVehicle(owner, vehicleA.id);
    const stillNotB = await getVehicle(owner, vehicleB.id);
    expect(stillA?.assignedEmployeeId).toBe(personId);
    expect(stillNotB?.assignedEmployeeId).toBeNull();
  });

  it("getAssignedVehicleForEmployee returns the Vehicle currently assigned, or null if none", async () => {
    const owner = await ownerClient();
    const vehicle = await createVehicle(owner, await minimalInput({ brand: "LookupBrand" }));
    const personId = await seedPerson("Lookup", "Target");

    expect(await getAssignedVehicleForEmployee(owner, personId)).toBeNull();

    await assignVehicle(owner, vehicle.id, personId);
    const found = await getAssignedVehicleForEmployee(owner, personId);
    expect(found?.brand).toBe("LookupBrand");

    await unassignVehicle(owner, vehicle.id);
    expect(await getAssignedVehicleForEmployee(owner, personId)).toBeNull();
  });

  it("getAssignedVehicleForEmployee returns null (not a permission error) for a caller without vehicles:read", async () => {
    const owner = await ownerClient();
    const vehicle = await createVehicle(owner, await minimalInput());
    const personId = await seedPerson("Hidden", "FromCaller");
    await assignVehicle(owner, vehicle.id, personId);

    const adminUsername = uniqueUsername("noreadlookup");
    const adminPassword = "NoReadLookup-Password-1";
    await seedAdmin(adminUsername, adminPassword);
    const admin = await signInAs(adminUsername, adminPassword);

    await expect(getAssignedVehicleForEmployee(admin, personId)).resolves.toBeNull();
  });

  it("rejects assigning a Vehicle to a non-existent Employee id with a friendly error", async () => {
    const owner = await ownerClient();
    const vehicle = await createVehicle(owner, await minimalInput());

    await expect(
      assignVehicle(owner, vehicle.id, "00000000-0000-0000-0000-000000000000")
    ).rejects.toThrow("ไม่พบพนักงานที่เลือก");
  });

  it("denies an Admin without vehicles:update from assigning a Vehicle", async () => {
    const owner = await ownerClient();
    const vehicle = await createVehicle(owner, await minimalInput());
    const personId = await seedPerson("Guarded", "Driver");

    const adminUsername = uniqueUsername("noassign");
    const adminPassword = "NoAssign-Password-1";
    await seedAdmin(adminUsername, adminPassword);
    const admin = await signInAs(adminUsername, adminPassword);

    await expect(assignVehicle(admin, vehicle.id, personId)).rejects.toThrow(PermissionDeniedError);
  });
});

describe("vehicle catalog references", () => {
  it("returns the type name and keeps brand/model text in sync", async () => {
    const owner = await ownerClient();
    const catalog = await seedCatalog({
      typeName: uniquePlate("ประเภท"),
      brandName: "Mitsubishi",
      modelName: "Triton",
    });
    const vehicle = await createVehicle(owner, {
      brandId: catalog.brandId,
      modelId: catalog.modelId,
      typeId: catalog.typeId,
      licensePlate: uniquePlate("กก"),
    });
    expect(vehicle.brand).toBe("Mitsubishi");
    expect(vehicle.model).toBe("Triton");
    expect(vehicle.typeName).toBe(catalog.typeName);
  });

  it("rejects a model that does not belong to the chosen brand", async () => {
    const owner = await ownerClient();
    const input = await minimalInput();
    const other = await seedCatalog({ brandName: "Nissan", modelName: "Navara" });
    await expect(createVehicle(owner, { ...input, modelId: other.modelId })).rejects.toThrow(
      "รุ่นรถไม่ตรงกับยี่ห้อที่เลือก"
    );
  });

  it("requires type, brand and model", async () => {
    const owner = await ownerClient();
    const input = await minimalInput();
    await expect(createVehicle(owner, { ...input, typeId: "" })).rejects.toThrow("กรุณาเลือกประเภทรถ");
    await expect(createVehicle(owner, { ...input, brandId: "" })).rejects.toThrow("กรุณาเลือกยี่ห้อรถ");
    await expect(createVehicle(owner, { ...input, modelId: "" })).rejects.toThrow("กรุณาเลือกรุ่นรถ");
  });

  it("rejects an update whose model belongs to a different brand", async () => {
    const owner = await ownerClient();
    const b1 = await seedCatalog({ brandName: "Ford", modelName: "Ranger" });
    const b2 = await seedCatalog({ brandName: "Mazda", modelName: "BT-50" });
    const vehicle = await createVehicle(owner, await minimalInput({ brand: "Ford", model: "Ranger" }));
    await expect(
      updateVehicle(owner, vehicle.id, {
        brandId: b2.brandId,
        modelId: b1.modelId,
        typeId: b1.typeId,
        licensePlate: vehicle.licensePlate,
      })
    ).rejects.toThrow("รุ่นรถไม่ตรงกับยี่ห้อที่เลือก");
  });

  it("updates the type and returns the new type name", async () => {
    const owner = await ownerClient();
    const vehicle = await createVehicle(owner, await minimalInput());
    const other = await seedCatalog({ typeName: uniquePlate("ประเภท") });
    const updated = await updateVehicle(owner, vehicle.id, {
      brandId: vehicle.brandId!,
      modelId: vehicle.modelId!,
      typeId: other.typeId,
      licensePlate: vehicle.licensePlate,
    });
    expect(updated.typeName).toBe(other.typeName);
  });

  it("rejects a well-formed but nonexistent type id", async () => {
    const owner = await ownerClient();
    const input = await minimalInput();
    await expect(createVehicle(owner, { ...input, typeId: crypto.randomUUID() })).rejects.toThrow(
      "ไม่พบประเภท ยี่ห้อ หรือรุ่นที่เลือก"
    );
  });

  it("rejects a malformed type id", async () => {
    const owner = await ownerClient();
    const input = await minimalInput();
    await expect(createVehicle(owner, { ...input, typeId: "abc" })).rejects.toThrow(
      "ข้อมูลประเภท ยี่ห้อ หรือรุ่นไม่ถูกต้อง"
    );
  });
});

describe("vehicle photos", () => {
  const png = () => new File([new Uint8Array([137, 80, 78, 71])], "car.png", { type: "image/png" });

  async function exists(path: string) {
    const { data } = await createServiceRoleSupabaseClient().storage.from("vehicle-photos").download(path);
    return data !== null;
  }

  async function owner() {
    const username = uniqueUsername("owner-photo");
    await seedOwner(username, "password123");
    return signInAs(username, "password123");
  }

  it("stores, keeps, replaces and removes a vehicle's photo", async () => {
    const supabase = await owner();
    const input = await minimalInput();

    const created = await createVehicle(supabase, { ...input, photo: png() });
    expect(created.photoPath).toBeTruthy();
    expect(await exists(created.photoPath!)).toBe(true);

    const untouched = await updateVehicle(supabase, created.id, input);
    expect(untouched.photoPath).toBe(created.photoPath);

    // A new file wins over the remove checkbox.
    const replaced = await updateVehicle(supabase, created.id, { ...input, photo: png(), removePhoto: true });
    expect(replaced.photoPath).not.toBe(created.photoPath);
    expect(await exists(replaced.photoPath!)).toBe(true);
    expect(await exists(created.photoPath!)).toBe(false);

    const removed = await updateVehicle(supabase, created.id, { ...input, removePhoto: true });
    expect(removed.photoPath).toBeNull();
    expect(await exists(replaced.photoPath!)).toBe(false);
  });

  it("reports photo files when the vehicles menu is reset (dry run)", async () => {
    const supabase = await owner();
    const vehicle = await createVehicle(supabase, { ...(await minimalInput()), photo: png() });

    const { data, error } = await supabase.rpc("reset_data", { p_target: "vehicles", p_dry_run: true });

    expect(error).toBeNull();
    expect(data.files).toContainEqual({ bucket: "vehicle-photos", path: vehicle.photoPath });
  });

  it("rejects a bad file without saving, and leaves no file behind when the write fails", async () => {
    const supabase = await owner();
    const input = await minimalInput();
    const bad = new File([new Uint8Array([1])], "car.gif", { type: "image/gif" });

    await expect(createVehicle(supabase, { ...input, photo: bad })).rejects.toThrow("รองรับเฉพาะรูป");

    await createVehicle(supabase, input);
    const storage = createServiceRoleSupabaseClient().storage.from("vehicle-photos");
    const before = (await storage.list("vehicles", { limit: 1000 })).data?.length ?? 0;
    await expect(createVehicle(supabase, { ...input, photo: png() })).rejects.toThrow("ทะเบียนรถนี้ถูกใช้งานอยู่แล้ว");
    const after = (await storage.list("vehicles", { limit: 1000 })).data?.length ?? 0;
    expect(after).toBe(before);
  });
});
