// Ticket 02: creates the first Owner account for local dev/testing.
//
// There is deliberately no Admin/Owner account-creation UI yet (that's
// ticket 04, Owner-exclusive per ADR-0003) and no public sign-up (Owners
// and Admins are never self-service, per CONTEXT.md). This script is the
// documented way to get a first Owner into a fresh local Supabase instance
// so you can actually log in and see the admin panel shell.
//
// Usage (see README.md):
//   npm run seed:owner -- --username=owner --password='Sup3r-Secret!' [--display-name='System Owner'] [--contact-email=owner@example.com]
//
// Requires `supabase start` to already be running and `.env.local`
// populated (same prerequisites as `npm test`).
import { createClient } from "@supabase/supabase-js";
import { config } from "dotenv";

config({ path: ".env.local" });

function usernameToSyntheticEmail(username) {
  // Mirrors lib/auth.ts#usernameToSyntheticEmail exactly. Kept as a plain
  // .mjs script (no TS build step) so it has no compiled-code dependency,
  // which means this one spot can't literally `import` that function —
  // if the suffix in lib/auth.ts ever changes, update it here too.
  return `${username.trim().toLowerCase()}@internal.local`;
}

function parseArgs(argv) {
  const args = {};
  for (const arg of argv) {
    const match = /^--([^=]+)=(.*)$/.exec(arg);
    if (match) {
      args[match[1]] = match[2];
    }
  }
  return args;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const username = args.username;
  const password = args.password;
  const displayName = args["display-name"]?.trim() || username;
  const contactEmail = args["contact-email"] ?? null;

  if (!username || !password) {
    console.error(
      "Usage: npm run seed:owner -- --username=<username> --password=<password> [--display-name=<name>] [--contact-email=<email>]"
    );
    process.exitCode = 1;
    return;
  }

  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

  if (!supabaseUrl || !serviceRoleKey) {
    console.error(
      "Missing NEXT_PUBLIC_SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY. Copy .env.local.example to .env.local and fill it in from `supabase status` first."
    );
    process.exitCode = 1;
    return;
  }

  const admin = createClient(supabaseUrl, serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });

  const email = usernameToSyntheticEmail(username);

  const { data: userData, error: createUserError } =
    await admin.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
    });

  if (createUserError || !userData?.user) {
    console.error(
      `Failed to create the Supabase Auth user: ${createUserError?.message ?? "unknown error"}`
    );
    process.exitCode = 1;
    return;
  }

  const { error: profileError } = await admin.from("profiles").insert({
    id: userData.user.id,
    username: username.toLowerCase(),
    display_name: displayName,
    role: "owner",
    contact_email: contactEmail,
  });

  if (profileError) {
    console.error(`Failed to create the profile row: ${profileError.message}`);
    // Best-effort cleanup so a failed seed doesn't leave an orphaned
    // auth.users row with no matching profile behind.
    await admin.auth.admin.deleteUser(userData.user.id);
    process.exitCode = 1;
    return;
  }

  console.log(`Seeded Owner "${username}" (${email}). You can now log in at /login.`);
}

main();
