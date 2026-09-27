# LINE integration (Employee App)

Employees link their LINE account from the app's profile page. A linked account can sign in with LINE and receives
notifications from the company's LINE Official Account (leave / repair decisions, new payslip).

## Setup (once)

1. In the LINE Developers console create one **Provider** with two channels:
   - a **LINE Login** channel (publish it), and
   - a **Messaging API** channel (the Official Account).
   Keep both under the same provider: the LINE Login `userId` is only valid for pushing through the Messaging API
   when both channels belong to the same provider.
2. In the LINE Login channel add the callback URL `<APP_PUBLIC_BASE_URL>/api/line/callback`.
3. Set in `.env.local` (see `.env.local.example`): `LINE_LOGIN_CHANNEL_ID`, `LINE_LOGIN_CHANNEL_SECRET`,
   `LINE_MESSAGING_ACCESS_TOKEN`, `APP_PUBLIC_BASE_URL`.
4. Apply `supabase/migrations/20260927090000_line_links.sql`.

Without the env vars `GET /api/employee-app/line` reports `available: false` and the app shows LINE as "not available yet".
Without `LINE_MESSAGING_ACCESS_TOKEN` linking and LINE sign-in work but nothing is pushed.

## Flow

- **Link**: app `POST /api/employee-app/line/link-start` → LINE Login URL (signed `state` bound to the employee) → LINE →
  `GET /api/line/callback` stores `line_links` → page redirects to `vconnect://line/linked?status=ok|error`.
- **Sign in**: app `POST /api/employee-app/line/login-start` → LINE → callback finds the linked employee, stores a
  one-time code (hashed, 2 minutes) → `vconnect://line/login?code=…` → app `POST /api/employee-app/line/login-exchange`
  → the same token response as `/login`. An unlinked LINE account gets `vconnect://line/login?error=not_linked`.
- **Manage**: `GET | PATCH { notifyEnabled } | DELETE /api/employee-app/line`.
- **Notify**: `lib/line.ts` `notifyPerson` is called (fire and forget, never throws) from `lib/leave.ts` `decide`,
  `lib/repairs.ts` `decideRepair` and `lib/payslips.ts` `upload`.
