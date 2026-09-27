import { describe, expect, it } from "vitest";
import {
  canPerform,
  hasPermission,
  type PermissionGrant,
} from "@/lib/permissions";
import type { Profile } from "@/lib/auth";

/**
 * Ticket 05: fast, pure unit tests for the grant-check logic — no
 * database, no I/O, per the spec's testing decision. Integration tests
 * for the schema/RLS/service-layer parts live in
 * tests/integration/permissions.test.ts.
 */

const adminId = "admin-1";
const otherAdminId = "admin-2";

function makeProfile(overrides: Partial<Profile>): Profile {
  return {
    id: adminId,
    username: "someone",
    display_name: "Someone",
    role: "admin",
    contact_email: null,
    must_change_password: false,
    is_active: true,
    theme_preference: null,
    ...overrides,
  };
}

describe("hasPermission", () => {
  it("returns true for a granted row", () => {
    const grants: PermissionGrant[] = [
      { admin_id: adminId, resource: "employees", action: "read", granted: true },
    ];

    expect(hasPermission(adminId, "employees", "read", grants)).toBe(true);
  });

  it("returns false for an explicit not-granted row", () => {
    const grants: PermissionGrant[] = [
      {
        admin_id: adminId,
        resource: "employees",
        action: "delete",
        granted: false,
      },
    ];

    expect(hasPermission(adminId, "employees", "delete", grants)).toBe(false);
  });

  it("returns false when the row is absent entirely (not just unset)", () => {
    // No rows at all for this admin/resource/action — e.g. a freshly
    // created Admin (ticket 04) with no grants seeded.
    expect(hasPermission(adminId, "website_content", "update", [])).toBe(
      false
    );
  });

  it("returns false for an unknown admin id even when other admins have grants", () => {
    const grants: PermissionGrant[] = [
      {
        admin_id: otherAdminId,
        resource: "company_settings",
        action: "update",
        granted: true,
      },
    ];

    expect(
      hasPermission("nonexistent-admin", "company_settings", "update", grants)
    ).toBe(false);
  });

  it("does not confuse grants for the same admin on a different resource or action", () => {
    const grants: PermissionGrant[] = [
      { admin_id: adminId, resource: "employees", action: "read", granted: true },
    ];

    expect(hasPermission(adminId, "employees", "update", grants)).toBe(false);
    expect(hasPermission(adminId, "website_content", "read", grants)).toBe(
      false
    );
  });

  it("does not confuse grants between two different admins", () => {
    const grants: PermissionGrant[] = [
      { admin_id: adminId, resource: "employees", action: "read", granted: true },
      {
        admin_id: otherAdminId,
        resource: "employees",
        action: "read",
        granted: false,
      },
    ];

    expect(hasPermission(adminId, "employees", "read", grants)).toBe(true);
    expect(hasPermission(otherAdminId, "employees", "read", grants)).toBe(
      false
    );
  });
});

describe("canPerform", () => {
  it("always allows an Owner regardless of matrix contents", () => {
    const owner = makeProfile({ id: "owner-1", role: "owner" });

    expect(canPerform(owner, "employees", "delete", [])).toBe(true);

    const grants: PermissionGrant[] = [
      {
        admin_id: "owner-1",
        resource: "employees",
        action: "delete",
        granted: false,
      },
    ];
    // Even an explicit false row for this id (which should never exist
    // for a real Owner, since Owners are never rows in this table) can't
    // override the role-based short-circuit.
    expect(canPerform(owner, "employees", "delete", grants)).toBe(true);
  });

  it("consults the matrix for an Admin: granted", () => {
    const admin = makeProfile({ role: "admin" });
    const grants: PermissionGrant[] = [
      {
        admin_id: adminId,
        resource: "employees",
        action: "create",
        granted: true,
      },
    ];

    expect(canPerform(admin, "employees", "create", grants)).toBe(true);
  });

  it("consults the matrix for an Admin: not granted", () => {
    const admin = makeProfile({ role: "admin" });

    expect(canPerform(admin, "employees", "create", [])).toBe(false);
  });

  it("denies when there is no signed-in profile at all", () => {
    expect(canPerform(null, "employees", "read", [])).toBe(false);
  });

  it("denies inactive and forced-password-change accounts", () => {
    const grants: PermissionGrant[] = [
      { admin_id: adminId, resource: "employees", action: "read", granted: true },
    ];
    expect(canPerform(makeProfile({ is_active: false }), "employees", "read", grants)).toBe(false);
    expect(canPerform(makeProfile({ must_change_password: true }), "employees", "read", grants)).toBe(false);
  });
});
