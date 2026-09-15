-- Ticket 08: Website Content editing (admin side).
--
-- Settles the previously-deferred "initial Website Content page list"
-- (spec's Out of Scope / CONTEXT.md's open question): Home, About Us,
-- Contact, Careers -- the exact four candidates floated during grilling,
-- with no strong reason found to add or drop any of them. See this
-- ticket's `## Comments` section in
-- .scratch/hr-back-office/issues/08-website-content-editing.md for the
-- full rationale.
--
-- `pages` is a FIXED set of rows -- per the spec's "Website Content model"
-- decision ("No dynamic page creation/deletion by Admins") and this
-- ticket's own acceptance criterion ("No UI exists for creating or
-- deleting pages"), the four rows below are seeded directly in this
-- migration, not created through any service-layer function or UI. There
-- is deliberately no insert/update/delete RLS policy for `pages` at all
-- (see below) -- not even for Owners -- since nothing in this build ever
-- writes to this table again after this migration.
create table if not exists public.pages (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique,
  title text not null,
  sort_order int not null,
  created_at timestamptz not null default now()
);

insert into public.pages (slug, title, sort_order) values
  ('home', 'Home', 1),
  ('about-us', 'About Us', 2),
  ('contact', 'Contact', 3),
  ('careers', 'Careers', 4)
on conflict (slug) do nothing;

-- `content_blocks` holds the actual editable text/image content within a
-- page. Kept deliberately simple per the ticket's "keep the shape simple"
-- instruction: `block_type` is `text` or `image`; `content` holds either
-- the literal text (for `text`) or an image URL/path (for `image`) --
-- both are just a string as far as this schema cares, the distinction is
-- purely for the UI to know which control to render. `position` is a
-- plain integer for display order within a page (lower first), not a
-- fractional/linked-list ordering scheme, since blocks are seeded once and
-- never reordered or added to by this ticket's UI.
--
-- Like `pages`, block *rows* are fixed (seeded below, one per page) --
-- this ticket's acceptance criteria only ever talk about *editing* a
-- block's existing content ("view a page's current content blocks" /
-- "edit a page's content blocks and save changes"), never adding or
-- removing one. So there is no insert/delete policy or service-layer
-- function for content_blocks either -- only select and update.
create table if not exists public.content_blocks (
  id uuid primary key default gen_random_uuid(),
  page_id uuid not null references public.pages (id) on delete cascade,
  block_type text not null check (block_type in ('text', 'image')),
  position int not null,
  content text not null default '',
  updated_at timestamptz not null default now()
);

create index if not exists content_blocks_page_id_idx
  on public.content_blocks (page_id, position);

insert into public.content_blocks (page_id, block_type, position, content)
select p.id, 'text', 1, 'Welcome to ' || p.title || '. Edit this text from the admin panel.'
from public.pages p
where not exists (
  select 1 from public.content_blocks cb where cb.page_id = p.id
);

alter table public.pages enable row level security;
alter table public.content_blocks enable row level security;

-- `pages` is Website Content resource metadata (CONTEXT.md: "Website
-- Content: ... a fixed, pre-defined set of public pages"), so per the
-- spec's "Permission enforcement point" decision ("every service-layer
-- function that ... reads ... Website Content checks the permission
-- matrix first, and RLS policies ... enforce the same rule as a second
-- layer"), listing pages is gated the same way as reading their content --
-- an Owner (always) or an Admin granted `website_content:read`. This is
-- the "your call" the ticket flagged; going with the uniform rule rather
-- than carving out an exception for page metadata keeps exactly one
-- enforcement story for the whole resource instead of two.
create policy "pages_read" on public.pages
  for select
  to authenticated
  using (
    public.is_owner()
    or exists (
      select 1 from public.permission_grants
      where admin_id = auth.uid()
        and resource = 'website_content'
        and action = 'read'
        and granted = true
    )
  );

-- Same read gate for the actual block content.
create policy "content_blocks_read" on public.content_blocks
  for select
  to authenticated
  using (
    public.is_owner()
    or exists (
      select 1 from public.permission_grants
      where admin_id = auth.uid()
        and resource = 'website_content'
        and action = 'read'
        and granted = true
    )
  );

-- Editing a block's content requires `website_content:update` (or Owner).
-- `with check` repeats the same condition so a session that satisfies
-- `using` at read time can't be raced/changed into satisfying only a
-- weaker check on write.
create policy "content_blocks_update" on public.content_blocks
  for update
  to authenticated
  using (
    public.is_owner()
    or exists (
      select 1 from public.permission_grants
      where admin_id = auth.uid()
        and resource = 'website_content'
        and action = 'update'
        and granted = true
    )
  )
  with check (
    public.is_owner()
    or exists (
      select 1 from public.permission_grants
      where admin_id = auth.uid()
        and resource = 'website_content'
        and action = 'update'
        and granted = true
    )
  );
