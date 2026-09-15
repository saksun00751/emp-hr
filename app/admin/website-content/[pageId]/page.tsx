import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { getCurrentProfile } from "@/lib/auth";
import { canPerform, getOwnGrants } from "@/lib/permissions";
import { createServerActionSupabaseClient } from "@/lib/supabase/action";
import { getPageWithBlocks, PermissionDeniedError } from "@/lib/website-content";
import { ContentBlockEditor } from "../content-block-editor";

export const metadata = {
  title: "Edit page - Emp-HR",
};

/**
 * Ticket 08: view/edit a single page's content blocks. Requires
 * `website_content:read` (or Owner) just to view -- gated by
 * `getPageWithBlocks` + RLS, same as the pages list. Whether the "Save"
 * controls render at all is decided here via `canPerform(..., "update",
 * ...)`, matching this ticket's "An Admin with only read granted sees a
 * read-only view with no save controls" acceptance criterion; the actual
 * enforcement of *that* still lives in `updateContentBlock` + RLS, this is
 * only a UX nicety so a read-only Admin isn't shown a Save button that
 * would just fail.
 */
export default async function EditPagePage({
  params,
}: {
  params: Promise<{ pageId: string }>;
}) {
  const { pageId } = await params;
  const supabase = await createServerActionSupabaseClient();
  const profile = await getCurrentProfile(supabase);

  if (!profile) {
    redirect("/login");
  }

  let page;
  try {
    page = await getPageWithBlocks(supabase, pageId);
  } catch (err) {
    if (err instanceof PermissionDeniedError) {
      return (
        <div className="flex flex-1 flex-col gap-4 bg-zinc-50 px-6 py-10 dark:bg-black">
          <p className="text-sm text-zinc-600 dark:text-zinc-400">
            You don&apos;t have permission to view Website Content.
          </p>
          <Link href="/admin/website-content" className="text-sm underline">
            Back
          </Link>
        </div>
      );
    }
    throw err;
  }

  if (!page) {
    notFound();
  }

  const grants = await getOwnGrants(supabase);
  const canUpdate = canPerform(profile, "website_content", "update", grants);

  return (
    <div className="flex flex-1 flex-col gap-6 bg-zinc-50 px-6 py-10 dark:bg-black">
      <div className="flex flex-col gap-1">
        <Link
          href="/admin/website-content"
          className="text-sm text-zinc-500 underline dark:text-zinc-400"
        >
          &larr; Website Content
        </Link>
        <h1 className="text-2xl font-semibold">{page.title}</h1>
        {!canUpdate && (
          <p className="text-sm text-zinc-600 dark:text-zinc-400">
            Read-only: you don&apos;t have{" "}
            <span className="font-mono">website_content:update</span>.
          </p>
        )}
      </div>

      <div className="flex flex-col gap-4">
        {page.blocks.map((block) => (
          <ContentBlockEditor
            key={block.id}
            block={block}
            pageId={page.id}
            canUpdate={canUpdate}
          />
        ))}
      </div>
    </div>
  );
}
