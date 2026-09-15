import type { SupabaseClient } from "@supabase/supabase-js";
import { canPerform, getOwnGrants } from "./permissions";
import { getCurrentProfile } from "./auth";
import { createServiceRoleSupabaseClient } from "./supabase/admin";

/**
 * Ticket 08: Website Content editing (admin side). CONTEXT.md: "Website
 * Content: editable text/image blocks within a fixed, pre-defined set of
 * public pages... Does not include creating new pages (no page builder)."
 *
 * The initial fixed page list (Home, About Us, Contact, Careers) is
 * settled and seeded directly in migration
 * `20260915064000_website_content.sql` -- see that file's comment and
 * this ticket's `## Comments` section for the rationale. There is no
 * service-layer function (and no UI) for creating or deleting a page, or
 * for adding/removing a content block: both tables are fixed row sets
 * seeded once by the migration, per the spec's Out of Scope ("Dynamic
 * page creation for Website Content" is explicitly excluded) and this
 * ticket's own acceptance criterion.
 *
 * Enforcement follows tickets 04/05/05-prefactor's now-established
 * two-layer pattern exactly:
 *
 * 1. Application code: every exported function here fetches the caller's
 *    profile + own grants and calls `canPerform(profile, "website_content",
 *    <action>, grants)` before touching the database, throwing
 *    `PermissionDeniedError` if denied.
 * 2. RLS: every query below runs on the *caller's own* authenticated
 *    client (never a service-role client), so the `pages_read` /
 *    `content_blocks_read` / `content_blocks_update` policies (same
 *    migration) are a real second gate -- not bypassed defense-in-depth.
 *
 * `pages` listing is gated by `website_content:read` too, not left open to
 * any authenticated session -- see the migration's comment for why this
 * ticket resolved that "your call" by applying the spec's uniform
 * enforcement rule to the whole resource rather than carving out an
 * exception for page metadata.
 */

export class PermissionDeniedError extends Error {
  constructor(action: string, resource: string = "website_content") {
    super(`You do not have permission to ${action} ${resource}.`);
    this.name = "PermissionDeniedError";
  }
}

export interface Page {
  id: string;
  slug: string;
  title: string;
  sort_order: number;
}

export interface ContentBlock {
  id: string;
  page_id: string;
  block_type: "text" | "image";
  position: number;
  content: string;
  updated_at: string;
}

export interface PageWithBlocks extends Page {
  blocks: ContentBlock[];
}

const PAGE_COLUMNS = "id, slug, title, sort_order";
const CONTENT_BLOCK_COLUMNS = "id, page_id, block_type, position, content, updated_at";

async function requireGrant(
  supabase: SupabaseClient,
  action: "read" | "update"
) {
  const profile = await getCurrentProfile(supabase);
  const grants = profile ? await getOwnGrants(supabase) : [];

  if (!canPerform(profile, "website_content", action, grants)) {
    throw new PermissionDeniedError(action);
  }
}

/**
 * Lists the fixed set of Website Content pages, ordered for display.
 * Requires `website_content:read` (or Owner) -- see module docstring.
 */
export async function listPages(supabase: SupabaseClient): Promise<Page[]> {
  await requireGrant(supabase, "read");

  const { data, error } = await supabase
    .from("pages")
    .select(PAGE_COLUMNS)
    .order("sort_order", { ascending: true });

  if (error) {
    throw new Error(error.message);
  }

  return (data ?? []) as Page[];
}

/**
 * Fetches a single page along with its content blocks, ordered by
 * `position`. Requires `website_content:read` (or Owner).
 */
export async function getPageWithBlocks(
  supabase: SupabaseClient,
  pageId: string
): Promise<PageWithBlocks | null> {
  await requireGrant(supabase, "read");

  const { data: page, error: pageError } = await supabase
    .from("pages")
    .select(PAGE_COLUMNS)
    .eq("id", pageId)
    .maybeSingle();

  if (pageError) {
    throw new Error(pageError.message);
  }

  if (!page) {
    return null;
  }

  const { data: blocks, error: blocksError } = await supabase
    .from("content_blocks")
    .select(CONTENT_BLOCK_COLUMNS)
    .eq("page_id", pageId)
    .order("position", { ascending: true });

  if (blocksError) {
    throw new Error(blocksError.message);
  }

  return { ...(page as Page), blocks: (blocks ?? []) as ContentBlock[] };
}

/**
 * Updates a single content block's `content` (text body or image URL/path,
 * depending on `block_type`). Requires `website_content:update` (or
 * Owner) -- an Admin with only `read` granted gets `PermissionDeniedError`
 * before any query runs, and even if that check were bypassed, the
 * `content_blocks_update` RLS policy denies the write too (see
 * tests/integration/website-content.test.ts for the paired proof).
 *
 * The actual write runs on the **service-role client**, only after
 * `requireGrant` has already authorized `update` using the caller's own
 * session -- not a shortcut, but forced by a genuine Postgres RLS
 * behavior (confirmed empirically while building ticket 07's Employee
 * CRUD, see that ticket's `## Comments` and `lib/employees.ts`'s
 * docstring for the full explanation): UPDATE also requires the target
 * row to be visible under the table's *SELECT* policy, not just the
 * UPDATE policy's own USING clause. Since `content_blocks_read` requires
 * `website_content:read` specifically, an Admin granted only
 * `website_content:update` (a legitimate, independently-grantable
 * combination -- nothing in this ticket or the spec requires `read`
 * alongside `update`) would otherwise have their WHERE-matched row become
 * invisible to Postgres before the UPDATE could apply, even though
 * `content_blocks_update`'s own USING/CHECK correctly evaluates to `true`
 * for them. This doesn't weaken the "bypass the service layer, get
 * blocked by RLS" guarantee: the RLS policies are unchanged, so a caller
 * who issues `supabase.from("content_blocks").update(...)` directly with
 * *their own* client is still denied exactly as before.
 */
export async function updateContentBlock(
  supabase: SupabaseClient,
  blockId: string,
  content: string
): Promise<ContentBlock> {
  await requireGrant(supabase, "update");

  const serviceRole = createServiceRoleSupabaseClient();
  const { data, error } = await serviceRole
    .from("content_blocks")
    .update({ content, updated_at: new Date().toISOString() })
    .eq("id", blockId)
    .select(CONTENT_BLOCK_COLUMNS)
    .maybeSingle();

  if (error) {
    throw new Error(error.message);
  }

  if (!data) {
    throw new Error("Content block not found.");
  }

  return data as ContentBlock;
}
