import type { PageWithBlocks } from "@/lib/website-content";

/**
 * Ticket 09: shared renderer for a public Website Content page's blocks,
 * used by all four fixed public routes (app/page.tsx, app/about-us,
 * app/contact, app/careers). Deliberately light-mode-only markup -- no
 * `dark:` classes anywhere in this file, matching the acceptance
 * criterion that these pages "always render in light mode" regardless of
 * the `.dark` class that ticket 06's admin theme toggle can put on
 * `<html>`. See app/layout.tsx and proxy.ts for how `.dark` is kept off
 * `<html>` in the first place for these routes; this component's own
 * light-only styling is a second, independent line of defense -- even if
 * `.dark` somehow ended up on `<html>` on a public route, nothing here
 * has a `dark:` variant to respond to it.
 *
 * `page` is `null` when `getPublicPageBySlug` finds no matching page row
 * (shouldn't happen for the four fixed slugs post-migration, but this
 * keeps the route from crashing if it ever does) and blocks may be an
 * empty array for a page that has no content blocks yet -- both render an
 * explicit empty state rather than nothing, per the ticket's "must not
 * crash" acceptance criterion.
 */
export function PublicPageContent({ page }: { page: PageWithBlocks | null }) {
  if (!page) {
    return (
      <main data-theme-content className="mx-auto flex w-full max-w-3xl flex-1 flex-col items-center justify-center px-6 py-24 text-center">
        <p className="text-zinc-600">This page isn&apos;t available yet.</p>
      </main>
    );
  }

  return (
    <main data-theme-content className="mx-auto flex w-full max-w-3xl flex-1 flex-col gap-8 px-6 py-16">
      <h1 className="text-3xl font-semibold text-zinc-900">{page.title}</h1>

      {page.blocks.length === 0 ? (
        <p className="text-zinc-600">
          Content for this page is coming soon.
        </p>
      ) : (
        <div className="flex flex-col gap-6">
          {page.blocks.map((block) =>
            block.block_type === "image" ? (
              // eslint-disable-next-line @next/next/no-img-element -- block.content is an admin-entered URL/path, not a static import next/image can optimize.
              <img
                key={block.id}
                src={block.content}
                alt=""
                className="max-w-full rounded-lg"
              />
            ) : (
              <p key={block.id} className="whitespace-pre-wrap text-zinc-700">
                {block.content}
              </p>
            )
          )}
        </div>
      )}
    </main>
  );
}
