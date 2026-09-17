import { createClient } from "@supabase/supabase-js";
import { config } from "dotenv";

config({ path: ".env.local", quiet: true });

async function main() {
  const names = [
    "NEXT_PUBLIC_SUPABASE_URL",
    "NEXT_PUBLIC_SUPABASE_ANON_KEY",
    "SUPABASE_SERVICE_ROLE_KEY",
  ];
  for (const name of names) {
    const value = process.env[name]?.trim();
    if (!value || value.startsWith("replace-with-")) {
      throw new Error(`Configure ${name} in .env.local first.`);
    }
  }

  const url = new URL(process.env.NEXT_PUBLIC_SUPABASE_URL.trim());
  if (!["http:", "https:"].includes(url.protocol) || url.username || url.password) {
    throw new Error("NEXT_PUBLIC_SUPABASE_URL must be an HTTP(S) API URL without credentials.");
  }
  console.log(`Checking database at ${url.origin} (read only)`);

  const options = {
    auth: { persistSession: false, autoRefreshToken: false },
    global: {
      fetch: (input, init) => fetch(input, { ...init, signal: AbortSignal.timeout(5000) }),
    },
  };
  const admin = createClient(url.href, process.env.SUPABASE_SERVICE_ROLE_KEY.trim(), options);
  const publicClient = createClient(url.href, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY.trim(), options);
  let failures = 0;

  // Zero-row GETs verify tables without downloading employee/account records.
  // Some hosted gateways return an empty 204 for HEAD even for missing tables.
  for (const table of ["profiles", "employees", "permission_grants", "pages", "content_blocks", "company_settings"]) {
    const { count, error, status } = await admin.from(table).select("*", { count: "exact" }).limit(0);
    if (error || count === null) {
      console.error(`FAIL ${table}: HTTP ${status}, code ${error?.code || "missing_count"}`);
      failures++;
    } else {
      console.log(`OK ${table}: ${count} rows`);
    }
  }

  const { count, error, status } = await publicClient.from("pages").select("id", { count: "exact" }).limit(0);
  if (error || count !== 4) {
    console.error(`FAIL public pages: expected 4 readable pages; HTTP ${status}, count ${count ?? "unavailable"}`);
    failures++;
  } else {
    console.log("OK public key and public page access");
  }

  if (failures) {
    console.error("Check the API URL, keys, running database, and applied migrations.");
    process.exitCode = 1;
  } else {
    console.log("Database connection verified. No data was changed.");
  }
}

main().catch((error) => {
  // Avoid logging request objects or environment values containing keys.
  console.error(error instanceof TypeError ? "Invalid database configuration or connection failure." : error.message);
  process.exitCode = 1;
});
