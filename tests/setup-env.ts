import { config } from "dotenv";

// The application may target hosted production data. Tests create users,
// update shared settings, and delete records, so use a separate local DB.
config({ path: ".env.test.local", quiet: true });

const databaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
if (databaseUrl && !["localhost", "127.0.0.1", "[::1]"].includes(new URL(databaseUrl).hostname)) {
  throw new Error("Tests require local Supabase. Configure .env.test.local with local credentials; hosted databases are blocked.");
}
