-- Ticket 09: Public website rendering.
--
-- An unauthenticated site visitor is not an Owner or an Admin at all --
-- there is no `profiles` row and no `permission_grants` row for them, so
-- the existing `pages_read` / `content_blocks_read` policies (migration
-- 20260915064000_website_content.sql), which only grant `select` to the
-- `authenticated` role gated by `website_content:read`, correctly deny a
-- real anonymous HTTP request. That's the right gate for the *admin* read
-- path but wrong for public rendering -- see lib/website-content.ts's
-- `getPublicPageBySlug` docstring for the matching application-layer
-- change.
--
-- `pages` and `content_blocks` only ever hold the fixed, pre-seeded rows
-- from ticket 08's migration (Home/About Us/Contact/Careers, one text
-- block each) -- there is no service-layer function or UI anywhere in
-- this build that inserts additional rows into either table. So granting
-- unconditional `select` to the `anon` role here does not expose
-- anything beyond the four fixed public pages and their blocks; there is
-- structurally nothing else in either table for it to expose. If a
-- future ticket ever adds real dynamic page/block creation, this policy
-- would need to be revisited alongside it.
create policy "pages_public_read" on public.pages
  for select
  to anon
  using (true);

create policy "content_blocks_public_read" on public.content_blocks
  for select
  to anon
  using (true);
