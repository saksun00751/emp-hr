import { config } from "dotenv";

// Vitest sets NODE_ENV=test, and Next.js's own env loader deliberately skips
// `.env.local` in the test environment (see
// node_modules/next/dist/docs/01-app/02-guides/environment-variables.md,
// "Test Environment Variables"). Tests here don't run inside Next's runtime
// at all, so we load `.env.local` ourselves with plain `dotenv`: that's
// where a developer points these tests at their `supabase start` instance.
config({ path: ".env.local" });
