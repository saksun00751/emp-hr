import Link from "next/link";
import { redirect } from "next/navigation";
import { getCurrentProfile } from "@/lib/auth";
import { createServerActionSupabaseClient } from "@/lib/supabase/action";
import { listPages, PermissionDeniedError, type Page } from "@/lib/website-content";

export const metadata = {
  title: "Website Content - Emp-HR",
};

/**
 * Ticket 08: lists the fixed Website Content pages. Requires
 * `website_content:read` (or Owner) -- the real gate is
 * `lib/website-content.ts#listPages` + RLS; here we just catch
 * `PermissionDeniedError` and render a friendly message instead of a
 * server error, per the spec's "freshly created Admin sees an
 * empty/read-only view rather than errors" story (23/14).
 */
export default async function WebsiteContentPage() {
  const supabase = await createServerActionSupabaseClient();
  const profile = await getCurrentProfile(supabase);

  if (!profile) {
    redirect("/login");
  }

  let pages: Page[];
  let denied = false;
  try {
    pages = await listPages(supabase);
  } catch (err) {
    if (err instanceof PermissionDeniedError) {
      denied = true;
      pages = [];
    } else {
      throw err;
    }
  }

  return (
    <div className="flex flex-1 flex-col gap-6 bg-zinc-50 px-6 py-10 dark:bg-black">
      <div className="flex flex-col gap-1">
        <h1 className="text-2xl font-semibold">Website Content</h1>
        <p className="text-sm text-zinc-600 dark:text-zinc-400">
          The public website has a fixed set of pages. Click into a page to
          view or edit its content blocks.
        </p>
      </div>

      {denied ? (
        <p className="text-sm text-zinc-600 dark:text-zinc-400">
          You don&apos;t have permission to view Website Content. Ask an
          Owner to grant you <span className="font-mono">website_content:read</span>.
        </p>
      ) : (
        <ul className="flex flex-col gap-2">
          {pages.map((page) => (
            <li key={page.id}>
              <Link
                href={`/admin/website-content/${page.id}`}
                className="inline-block rounded-lg border border-black/[.08] bg-white px-4 py-3 text-sm font-medium transition-colors hover:bg-black/[.03] dark:border-white/[.1] dark:bg-zinc-900 dark:hover:bg-[#1a1a1a]"
              >
                {page.title}
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
