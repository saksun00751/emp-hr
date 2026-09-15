"use client";

import { useActionState } from "react";
import type { ContentBlock } from "@/lib/website-content";
import {
  updateContentBlockAction,
  type UpdateContentBlockState,
} from "./actions";

const initialState: UpdateContentBlockState = {};

/**
 * One content block: a form to edit its content, only rendered with a
 * save control when the caller has `website_content:update` (checked by
 * the parent page and passed down as `canUpdate`). Without it, the block
 * renders as plain read-only text -- ticket 08's "An Admin with only read
 * granted sees a read-only view with no save controls" acceptance
 * criterion.
 */
export function ContentBlockEditor({
  block,
  pageId,
  canUpdate,
}: {
  block: ContentBlock;
  pageId: string;
  canUpdate: boolean;
}) {
  const [state, formAction, pending] = useActionState(
    updateContentBlockAction,
    initialState
  );

  return (
    <div className="flex flex-col gap-2 rounded-lg border border-black/[.08] bg-white p-4 dark:border-white/[.1] dark:bg-zinc-900">
      <div className="text-xs font-medium uppercase tracking-wide text-zinc-500 dark:text-zinc-400">
        {block.block_type} block
      </div>

      {canUpdate ? (
        <form action={formAction} className="flex flex-col gap-2">
          <input type="hidden" name="blockId" value={block.id} />
          <input type="hidden" name="pageId" value={pageId} />
          {block.block_type === "image" ? (
            <input
              type="text"
              name="content"
              defaultValue={block.content}
              placeholder="Image URL or path"
              className="rounded-md border border-black/[.15] bg-transparent px-3 py-2 text-sm dark:border-white/[.2]"
            />
          ) : (
            <textarea
              name="content"
              defaultValue={block.content}
              rows={4}
              className="rounded-md border border-black/[.15] bg-transparent px-3 py-2 text-sm dark:border-white/[.2]"
            />
          )}
          <button
            type="submit"
            disabled={pending}
            className="self-start rounded-full border border-black/[.15] px-4 py-1.5 text-sm transition-colors hover:bg-black/[.04] disabled:opacity-60 dark:border-white/[.2] dark:hover:bg-[#1a1a1a]"
          >
            {pending ? "Saving..." : "Save"}
          </button>
          {state.error && (
            <p role="alert" className="text-sm text-red-600 dark:text-red-400">
              {state.error}
            </p>
          )}
          {state.success && (
            <p className="text-sm text-green-700 dark:text-green-400">Saved.</p>
          )}
        </form>
      ) : (
        <p className="whitespace-pre-wrap text-sm text-zinc-700 dark:text-zinc-300">
          {block.content}
        </p>
      )}
    </div>
  );
}
