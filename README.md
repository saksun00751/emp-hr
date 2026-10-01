This is a [Next.js](https://nextjs.org) project bootstrapped with [`create-next-app`](https://nextjs.org/docs/app/api-reference/cli/create-next-app).

## Local Supabase setup

This app is backed by [Supabase](https://supabase.com) (Postgres + Auth). The application can use a hosted or local project through `.env.local`. Integration tests use a separate **local** Supabase stack configured in `.env.test.local`.

The application reads and writes actual Postgres records; local Supabase is a real database, not a mock. Check the configured connection without changing any data:

```bash
npm run db:check
```

The check verifies the six application tables and anonymous access to the four public pages. It prints row counts, never credentials or employee records. This verifies connectivity, not every permission or application operation.

### Using a hosted Supabase project

The same application clients also support a hosted project. Set these values in `.env.local` (and in your hosting environment before building):

```dotenv
NEXT_PUBLIC_SUPABASE_URL=https://YOUR_PROJECT_REF.supabase.co
NEXT_PUBLIC_SUPABASE_ANON_KEY=YOUR_PROJECT_PUBLIC_KEY
SUPABASE_SERVICE_ROLE_KEY=YOUR_PROJECT_SERVER_SECRET_KEY
```

Use the project's public anon/publishable key for the public key and its server-only service-role/secret key for the server key. Never put the server key in a `NEXT_PUBLIC_` variable or commit `.env.local`.

Provision the schema by applying the migrations in `supabase/migrations/` in filename order to the intended project. Changing the API URL does not create tables or transfer local data. Then run `npm run db:check`; for an empty database, create the first Owner with `npm run seed:owner` as described below. Restart the development server after changing `.env.local`, or rebuild for deployment because Next.js embeds public variables during the build. The `/admin/supplies` queue reads employee supply requests from emp-api's shared database; grant `supplies:read` to view and `supplies:update` to decide. The `20261001030000` Telegram outbox and `20261001120000` supply migrations are mirrored in emp-api with the same version and content; apply each version once per Supabase project.

For a fresh project without CLI access, `supabase/bootstrap.sql` combines the current migrations into one transaction for the Supabase SQL Editor. Run it once, only on a project without the application tables. It is a snapshot of the existing schema, including its current permission policies; it does not resolve the outstanding review findings. It does not create Owner credentials or migrate local records. SQL Editor execution does not update the CLI migration history, so reconcile the listed migration versions before subsequently using `supabase db push`.

The integration suite creates and modifies records. It loads `.env.test.local` instead of `.env.local` and rejects hosted database URLs. Keep local test credentials in `.env.test.local` using the same three variable names. Both files are git-ignored.

Prerequisites:

- [Docker](https://docs.docker.com/get-docker/) (or a Docker-compatible runtime such as [Colima](https://github.com/abiosoft/colima)) running locally — the Supabase CLI runs Postgres, GoTrue, PostgREST, etc. as containers.

Steps:

1. Start the local stack: `npm run supabase:start` (first run pulls container images and can take a few minutes; subsequent runs are fast).
2. For local app development, copy `.env.local.example` to `.env.local` and fill in the keys printed by `supabase start`. For tests, put the local URL and keys in `.env.test.local`. Keep `.env.local` pointed at the hosted project if that is what the application should use.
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
npm run seed:owner -- --username=owner --password='Sup3r-Secret!' [--display-name='System Owner'] [--contact-email=owner@example.com]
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
