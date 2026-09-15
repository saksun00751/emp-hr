This is a [Next.js](https://nextjs.org) project bootstrapped with [`create-next-app`](https://nextjs.org/docs/app/api-reference/cli/create-next-app).

## Local Supabase setup

This app is backed by [Supabase](https://supabase.com) (Postgres + Auth). Local development and the integration test suite both run against a **local** Supabase stack via the Supabase CLI (already a dev dependency — no separate install needed), not the hosted service.

Prerequisites:

- [Docker](https://docs.docker.com/get-docker/) (or a Docker-compatible runtime such as [Colima](https://github.com/abiosoft/colima)) running locally — the Supabase CLI runs Postgres, GoTrue, PostgREST, etc. as containers.

Steps:

1. Start the local stack: `npm run supabase:start` (first run pulls container images and can take a few minutes; subsequent runs are fast).
2. Copy `.env.local.example` to `.env.local` and fill in `NEXT_PUBLIC_SUPABASE_ANON_KEY` / `SUPABASE_SERVICE_ROLE_KEY` with the values printed by `supabase start` (or `npx supabase status` if it's already running).
3. Run the app (`npm run dev`) or the test suite (`npm test`) as usual.
4. When done, `npm run supabase:stop` shuts the local stack down.

Schema changes live as SQL files under `supabase/migrations/`, created with `npx supabase migration new <name>` and applied automatically by `supabase start` (or `npx supabase db reset` to reapply from scratch against an already-running instance).

## Auth / seeding the first Owner account

Owners and Admins log in with a username + password (Auth Login, not
email — see `docs/adr/0001-supabase-auth-with-synthetic-email.md`). There is
no sign-up UI: the first Owner account for a fresh local Supabase instance
is created with a seed script.

```bash
npm run supabase:start   # if not already running
npm run seed:owner -- --username=owner --password='Sup3r-Secret!' [--contact-email=owner@example.com]
```

Then visit `/login` (`npm run dev`) and sign in with that username +
password to land on the `/admin` panel shell. Subsequent Admin accounts are
created by an Owner (ticket 04) — this script exists only to bootstrap the
first account.

## Testing

Tests use [Vitest](https://vitest.dev). Integration tests (`tests/integration/`) hit the real local Supabase instance from the setup above — nothing is mocked, per this project's testing conventions, so **`supabase start` must be running** before `npm test` will pass.

```bash
npm run supabase:start   # once per session, if not already running
npm test                 # runs once
npm run test:watch       # watch mode
```

## Getting Started

First, run the development server:

```bash
npm run dev
# or
yarn dev
# or
pnpm dev
# or
bun dev
```

Open [http://localhost:3000](http://localhost:3000) with your browser to see the result.

You can start editing the page by modifying `app/page.tsx`. The page auto-updates as you edit the file.

This project uses [`next/font`](https://nextjs.org/docs/app/building-your-application/optimizing/fonts) to automatically optimize and load [Geist](https://vercel.com/font), a new font family for Vercel.

## Learn More

To learn more about Next.js, take a look at the following resources:

- [Next.js Documentation](https://nextjs.org/docs) - learn about Next.js features and API.
- [Learn Next.js](https://nextjs.org/learn) - an interactive Next.js tutorial.

You can check out [the Next.js GitHub repository](https://github.com/vercel/next.js) - your feedback and contributions are welcome!

## Deploy on Vercel

The easiest way to deploy your Next.js app is to use the [Vercel Platform](https://vercel.com/new?utm_medium=default-template&filter=next.js&utm_source=create-next-app&utm_campaign=create-next-app-readme) from the creators of Next.js.

Check out our [Next.js deployment documentation](https://nextjs.org/docs/app/building-your-application/deploying) for more details.
