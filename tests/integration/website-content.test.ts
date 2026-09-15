import { describe, expect, it } from "vitest";
import { setPermissionGrant } from "@/lib/permissions";
import { signInWithUsername, usernameToSyntheticEmail } from "@/lib/auth";
import { createServiceRoleSupabaseClient } from "@/lib/supabase/admin";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import {
  getPageWithBlocks,
  getPublicPageBySlug,
  listPages,
  PermissionDeniedError,
  PUBLIC_PAGE_SLUGS,
  updateContentBlock,
  type PublicPageSlug,
} from "@/lib/website-content";

/**
 * Ticket 08 integration tests: Website Content editing (admin side).
 * Mirrors tickets 04/05's testing style -- calls `lib/website-content.ts`'s
 * service-layer functions directly against a real local Supabase
 * instance, no mocking. Prerequisite: `supabase start` (or
 * `npm run supabase:start`) must be running and `.env.local` populated.
 *
 * `pages`/`content_blocks` are fixed, seeded rows (migration
 * 20260915064000_website_content.sql) -- these tests read the seeded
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

/**
 * Ticket 09 integration tests: public/anonymous access to Website
 * Content. `getPublicPageBySlug` takes no client/session at all (see its
 * docstring in lib/website-content.ts for why -- it must work identically
 * whether or not the calling browser happens to carry a signed-in
 * Owner/Admin session), so these tests call it directly rather than
 * constructing a caller client. Separately, the raw-`select()` tests
 * below use a genuinely anonymous (`anon`-role) client -- exactly what an
 * unauthenticated site visitor's request looks like at the RLS layer --
 * to prove the new `pages_public_read` / `content_blocks_public_read`
 * policies (migration 20260915080000_public_website_content_access.sql)
 * exist and are scoped to `select` only, as a second, independent line of
 * defense even though `getPublicPageBySlug` itself bypasses RLS via the
 * service-role client.
 */
describe("getPublicPageBySlug", () => {
  it.each(PUBLIC_PAGE_SLUGS)(
    "resolves the %s page and its blocks with no caller/session at all",
    async (slug) => {
      const page = await getPublicPageBySlug(slug);

      expect(page?.slug).toBe(slug);
      expect(page?.blocks.length).toBeGreaterThan(0);
    }
  );

  it("does not require website_content:read -- an Admin with no grants at all still sees the public page content, unlike listPages/getPageWithBlocks", async () => {
    const adminUsername = uniqueUsername("visitor-like-admin");
    const adminPassword = "Visitor-Password-1";
    await seedAdmin(adminUsername, adminPassword);
    // Sign in as this no-grants Admin, purely to prove the *ambient*
    // session has no bearing on the result: getPublicPageBySlug takes no
    // client/session parameter at all, so there is nothing for this
    // session to influence even if it were somehow picked up.
    await signInAs(adminUsername, adminPassword);

    // Contrast with listPages/getPageWithBlocks, which reject this exact
    // account with PermissionDeniedError (see the earlier describe block).
    const page = await getPublicPageBySlug("home");
    expect(page?.slug).toBe("home");
  });

  it("only ever resolves one of the four fixed public slugs -- an arbitrary/unexpected slug value returns null, not a lookup of some other row", async () => {
    const result = await getPublicPageBySlug(
      "not-a-real-page" as PublicPageSlug
    );

    expect(result).toBeNull();
  });

  it("exposes nothing beyond the four fixed pages/blocks -- an anonymous client's raw select() over pages/content_blocks returns exactly the seeded rows, not an unbounded table", async () => {
    const anonClient = createServerSupabaseClient();

    const { data: rawPages, error: pagesError } = await anonClient
      .from("pages")
      .select("slug");
    expect(pagesError).toBeNull();
    expect((rawPages ?? []).map((p) => p.slug).sort()).toEqual(
      [...PUBLIC_PAGE_SLUGS].sort()
    );

    const serviceRole = createServiceRoleSupabaseClient();
    const { data: allBlocks } = await serviceRole
      .from("content_blocks")
      .select("id");
    const { data: rawBlocks, error: blocksError } = await anonClient
      .from("content_blocks")
      .select("id");
    expect(blocksError).toBeNull();
    expect((rawBlocks ?? []).length).toBe((allBlocks ?? []).length);
  });

  it("an anonymous client still cannot update a content block -- the public anon RLS policy only granted select, not update", async () => {
    const anonClient = createServerSupabaseClient();
    const { block } = await getHomePageAndBlock();
    const originalContent = block.content;

    const { data: updateData } = await anonClient
      .from("content_blocks")
      .update({ content: "should not persist (anon)" })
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
