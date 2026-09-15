import { describe, expect, it } from "vitest";
import { setPermissionGrant } from "@/lib/permissions";
import { signInWithUsername, usernameToSyntheticEmail } from "@/lib/auth";
import { createServiceRoleSupabaseClient } from "@/lib/supabase/admin";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import {
  getPageWithBlocks,
  listPages,
  PermissionDeniedError,
  updateContentBlock,
} from "@/lib/website-content";

/**
 * Ticket 08 integration tests: Website Content editing (admin side).
 * Mirrors tickets 04/05's testing style -- calls `lib/website-content.ts`'s
 * service-layer functions directly against a real local Supabase
 * instance, no mocking. Prerequisite: `supabase start` (or
 * `npm run supabase:start`) must be running and `.env.local` populated.
 *
 * `pages`/`content_blocks` are fixed, seeded rows (migration
 * 20260915063000_website_content.sql) -- these tests read the seeded
 * "Home" page rather than creating fixtures, since there's no
 * create-a-page service function to seed with (by design, per the
 * ticket).
 */

function uniqueUsername(prefix: string) {
  return `${prefix}-${crypto.randomUUID().slice(0, 8)}`;
}

async function seedOwner(username: string, password: string) {
  const admin = createServiceRoleSupabaseClient();
  const email = usernameToSyntheticEmail(username);

  const { data: userData, error: createUserError } =
    await admin.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
    });

  if (createUserError || !userData.user) {
    throw createUserError ?? new Error("Failed to create test Owner");
  }

  const { error: profileError } = await admin.from("profiles").insert({
    id: userData.user.id,
    username,
    role: "owner",
  });

  if (profileError) {
    throw profileError;
  }

  return userData.user.id;
}

async function seedAdmin(username: string, password: string) {
  const admin = createServiceRoleSupabaseClient();
  const email = usernameToSyntheticEmail(username);

  const { data: userData, error: createUserError } =
    await admin.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
    });

  if (createUserError || !userData.user) {
    throw createUserError ?? new Error("Failed to create test Admin");
  }

  const { error: profileError } = await admin.from("profiles").insert({
    id: userData.user.id,
    username,
    role: "admin",
  });

  if (profileError) {
    throw profileError;
  }

  return userData.user.id;
}

async function signInAs(username: string, password: string) {
  const supabase = createServerSupabaseClient();
  await signInWithUsername(username, password, supabase);
  return supabase;
}

async function seedOwnerSession() {
  const ownerUsername = uniqueUsername("owner");
  const ownerPassword = "Owner-Password-1";
  await seedOwner(ownerUsername, ownerPassword);
  return signInAs(ownerUsername, ownerPassword);
}

/** Reads the seeded Home page + its blocks via the service-role client (bypasses RLS/permissions). */
async function getHomePageAndBlock() {
  const serviceRole = createServiceRoleSupabaseClient();
  const { data: page, error: pageError } = await serviceRole
    .from("pages")
    .select("id, slug, title")
    .eq("slug", "home")
    .single();

  if (pageError || !page) {
    throw pageError ?? new Error("Seeded Home page not found");
  }

  const { data: block, error: blockError } = await serviceRole
    .from("content_blocks")
    .select("id, content")
    .eq("page_id", page.id)
    .order("position", { ascending: true })
    .limit(1)
    .single();

  if (blockError || !block) {
    throw blockError ?? new Error("Seeded Home block not found");
  }

  return { page, block };
}

describe("listPages / getPageWithBlocks", () => {
  it("the fixed page list is Home, About Us, Contact, Careers", async () => {
    const ownerClient = await seedOwnerSession();
    const pages = await listPages(ownerClient);

    expect(pages.map((p) => p.slug)).toEqual([
      "home",
      "about-us",
      "contact",
      "careers",
    ]);
  });

  it("an Owner can always view a page's content blocks", async () => {
    const ownerClient = await seedOwnerSession();
    const { page } = await getHomePageAndBlock();

    const result = await getPageWithBlocks(ownerClient, page.id);
    expect(result?.slug).toBe("home");
    expect(result?.blocks.length).toBeGreaterThan(0);
  });

  it("an Admin granted website_content:read can view pages and their blocks", async () => {
    const ownerClient = await seedOwnerSession();
    const adminUsername = uniqueUsername("reader");
    const adminPassword = "Reader-Password-1";
    const adminId = await seedAdmin(adminUsername, adminPassword);
    await setPermissionGrant(
      ownerClient,
      adminId,
      "website_content",
      "read",
      true
    );

    const adminClient = await signInAs(adminUsername, adminPassword);
    const { page } = await getHomePageAndBlock();

    const pages = await listPages(adminClient);
    expect(pages.some((p) => p.slug === "home")).toBe(true);

    const result = await getPageWithBlocks(adminClient, page.id);
    expect(result?.id).toBe(page.id);
  });

  it("an Admin without website_content:read is denied by the service layer and RLS returns nothing", async () => {
    const adminUsername = uniqueUsername("noaccess");
    const adminPassword = "No-Access-Password-1";
    await seedAdmin(adminUsername, adminPassword);
    const adminClient = await signInAs(adminUsername, adminPassword);

    await expect(listPages(adminClient)).rejects.toThrow(
      PermissionDeniedError
    );

    const { page } = await getHomePageAndBlock();
    await expect(getPageWithBlocks(adminClient, page.id)).rejects.toThrow(
      PermissionDeniedError
    );

    // RLS gate: bypassing lib/website-content.ts entirely.
    const { data: rawPages } = await adminClient.from("pages").select("*");
    expect(rawPages ?? []).toHaveLength(0);

    const { data: rawBlocks } = await adminClient
      .from("content_blocks")
      .select("*");
    expect(rawBlocks ?? []).toHaveLength(0);
  });
});

describe("updateContentBlock", () => {
  it("an Admin with website_content:update can change a block's content and it persists", async () => {
    const ownerClient = await seedOwnerSession();
    const adminUsername = uniqueUsername("editor");
    const adminPassword = "Editor-Password-1";
    const adminId = await seedAdmin(adminUsername, adminPassword);
    await setPermissionGrant(
      ownerClient,
      adminId,
      "website_content",
      "read",
      true
    );
    await setPermissionGrant(
      ownerClient,
      adminId,
      "website_content",
      "update",
      true
    );

    const adminClient = await signInAs(adminUsername, adminPassword);
    const { block } = await getHomePageAndBlock();
    const newContent = `Updated by test ${crypto.randomUUID()}`;

    const updated = await updateContentBlock(adminClient, block.id, newContent);
    expect(updated.content).toBe(newContent);

    const serviceRole = createServiceRoleSupabaseClient();
    const { data: persisted } = await serviceRole
      .from("content_blocks")
      .select("content")
      .eq("id", block.id)
      .single();
    expect(persisted?.content).toBe(newContent);
  });

  it("an Admin granted ONLY website_content:update (no read) can still update — Postgres RLS requires SELECT-policy visibility for UPDATE's RETURNING, so this proves the service-role write path (see lib/website-content.ts's docstring) actually routes around it", async () => {
    const ownerClient = await seedOwnerSession();
    const adminUsername = uniqueUsername("updateonly");
    const adminPassword = "UpdateOnly-Password-1";
    const adminId = await seedAdmin(adminUsername, adminPassword);
    await setPermissionGrant(
      ownerClient,
      adminId,
      "website_content",
      "update",
      true
    );
    // Deliberately no `read` grant.

    const adminClient = await signInAs(adminUsername, adminPassword);
    const { block } = await getHomePageAndBlock();
    const newContent = `Update-only test ${crypto.randomUUID()}`;

    const updated = await updateContentBlock(adminClient, block.id, newContent);
    expect(updated.content).toBe(newContent);

    const serviceRole = createServiceRoleSupabaseClient();
    const { data: persisted } = await serviceRole
      .from("content_blocks")
      .select("content")
      .eq("id", block.id)
      .single();
    expect(persisted?.content).toBe(newContent);
  });

  it("an Admin without website_content:update is denied by the service layer, and RLS blocks the underlying update too (content unchanged)", async () => {
    const ownerClient = await seedOwnerSession();
    const adminUsername = uniqueUsername("readonly");
    const adminPassword = "Readonly-Password-1";
    const adminId = await seedAdmin(adminUsername, adminPassword);
    // Granted read, but deliberately not update.
    await setPermissionGrant(
      ownerClient,
      adminId,
      "website_content",
      "read",
      true
    );

    const adminClient = await signInAs(adminUsername, adminPassword);
    const { block } = await getHomePageAndBlock();
    const originalContent = block.content;
    const attemptedContent = `Should not persist ${crypto.randomUUID()}`;

    // Application-level gate.
    await expect(
      updateContentBlock(adminClient, block.id, attemptedContent)
    ).rejects.toThrow(PermissionDeniedError);

    // RLS gate: bypassing lib/website-content.ts entirely.
    const { data: updateData } = await adminClient
      .from("content_blocks")
      .update({ content: attemptedContent })
      .eq("id", block.id)
      .select();
    expect(updateData ?? []).toHaveLength(0);

    const serviceRole = createServiceRoleSupabaseClient();
    const { data: persisted } = await serviceRole
      .from("content_blocks")
      .select("content")
      .eq("id", block.id)
      .single();
    expect(persisted?.content).toBe(originalContent);
  });

  it("an Admin with no grants at all is denied both ways", async () => {
    const adminUsername = uniqueUsername("nogrants");
    const adminPassword = "No-Grants-Password-1";
    await seedAdmin(adminUsername, adminPassword);
    const adminClient = await signInAs(adminUsername, adminPassword);

    const { block } = await getHomePageAndBlock();
    const originalContent = block.content;

    await expect(
      updateContentBlock(adminClient, block.id, "attempted")
    ).rejects.toThrow(PermissionDeniedError);

    const { data: updateData } = await adminClient
      .from("content_blocks")
      .update({ content: "attempted" })
      .eq("id", block.id)
      .select();
    expect(updateData ?? []).toHaveLength(0);

    const serviceRole = createServiceRoleSupabaseClient();
    const { data: persisted } = await serviceRole
      .from("content_blocks")
      .select("content")
      .eq("id", block.id)
      .single();
    expect(persisted?.content).toBe(originalContent);
  });
});
