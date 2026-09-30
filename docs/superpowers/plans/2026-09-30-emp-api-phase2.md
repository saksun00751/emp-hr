# emp-api phase 2 Implementation Plan (real DB, docs, LINE)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development. Steps use checkbox syntax.

**Goal:** Run emp-api against the hosted Supabase safely, add self-enforcing HTML API docs, and port LINE.

**Spec:** `emp-hr/docs/superpowers/specs/2026-09-30-emp-api-phase2-design.md` (read it first; it is the authority for behaviour, endpoints and error codes). Phase-1 spec/plan for conventions: `2026-09-30-emp-api-design.md`, `2026-09-30-emp-api.md`.

**Working dir:** `~/Desktop/emp-api` (own git repo). Read-only reference: emp-hr `lib/line.ts`, `lib/line-route.ts`, `lib/employee-auth.ts` (`loginVerifiedPerson`), `app/api/line/callback/route.ts`, `app/api/employee-app/line/**`. Never modify emp-hr. Never print secret values from env files. ESM NodeNext: relative imports end in `.js`. Commit trailer: `Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>`. Test-first, one commit per task.

**Order:** A → B → C1 → C2 → D. (B before C so LINE routes are documented from day one.)

---

## Task A: Real DB configuration and test safety

**Files:** create `.env`, rewrite `.env.test` (both git-ignored), `scripts/db-check.ts`, `scripts/sweep.ts`, `tests/helpers/marker.ts`, `tests/global-teardown.ts`; modify `tests/setup-env.ts`, `tests/helpers/seed.ts`, `vitest.config.ts`, `package.json`, `.env.example`, `README.md`.

- [ ] **A1. Create env files without printing values.** From `../emp-hr/.env.local` copy `NEXT_PUBLIC_SUPABASE_URL`→`SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `EMPLOYEE_APP_JWT_SECRET`, `LINE_LOGIN_CHANNEL_ID`, `LINE_LOGIN_CHANNEL_SECRET`, `LINE_MESSAGING_ACCESS_TOKEN` into `.env`; add `PORT=4000`. `.env.test` gets the same Supabase/JWT values (no LINE keys needed by tests) plus `ALLOW_REAL_DB_TESTS=yes`. `APP_PUBLIC_BASE_URL` is left unset for now (the user sets it after deploying). Verify with a script that prints only variable *names* present and the Supabase *host*.
- [ ] **A2. Marker + guard.** `tests/helpers/marker.ts` exports `TEST_MARKER = "__emp-api-test__"`. Rewrite `tests/setup-env.ts`: load `.env.test`; if `SUPABASE_URL` is missing throw; if host is not local **and** `ALLOW_REAL_DB_TESTS !== "yes"` throw with an explanatory message; `console.warn` one line `Running tests against <host>` (host only). Unit-test the guard logic by extracting it to `tests/helpers/guard.ts` (`assertTestDatabaseAllowed(env)`): throws on non-local host without the flag; passes on local host; passes on hosted host with the flag; throws when URL missing.
- [ ] **A3. Seed helper uses the marker.** In `tests/helpers/seed.ts`: employees get `last_name: TEST_MARKER`; `leaveType` default names and any name passed are stored as `` `${TEST_MARKER}-${name}` `` (return the stored name, so existing assertions on `type.name` keep working); make sure no seeded row can lack the marker. Keep the existing cleanup by tracked ids.
- [ ] **A4. Sweep.** `scripts/sweep.ts` (run with tsx, uses `src/db/supabase.js` and `.env.test`): finds `people` where `last_name = TEST_MARKER`; for each deletes storage folder `leave-attachments/<id>/`, `line_links`/`line_login_codes` (cascade via people, but delete explicitly if no cascade), `leave_requests`, `leave_balances`, `employments`, then the person; then deletes `leave_types` whose name starts with the marker. Prints counts only. It must never delete a row that lacks the marker. Add `tests/global-teardown.ts` (vitest `globalSetup` with returned teardown) that runs the same function after the whole suite. Export the sweep function from a module (`scripts/sweep-lib.ts`) so both use it; add a unit-level safety test that the sweep's queries are all filtered by the marker (mock the Supabase client and assert every delete call has a marker-derived filter).
- [ ] **A5. Preflight.** `scripts/db-check.ts` (`npm run db:check`): read-only `select ... limit 1` on each required table and a storage bucket lookup; prints ✔/✘ per item and exits non-zero if any is missing. Never writes.
- [ ] **A6. Scripts.** `package.json`: `"test": "vitest run"` stays; add `"db:check": "tsx scripts/db-check.ts"`, `"test:sweep": "tsx scripts/sweep.ts"`. `.env.example` documents `ALLOW_REAL_DB_TESTS`, and the optional LINE group is added in C1.
- [ ] **A7. Run, in this order, stopping on any surprise:** `npm run db:check` (must be all ✔; if a table is missing, STOP and report — do not create tables) → `npx vitest run tests/unit` → ONE integration file (`tests/integration/auth-login.test.ts`) → confirm no leftover: run a read-only count of people with the marker (must be 0) → the full suite → leftover count again (0). Report the counts.
- [ ] **A8. README:** document real-DB testing, the flag, the marker, `test:sweep`, `db:check`. Commit.

---

## Task B: Self-enforcing HTML API docs

**Files:** create `src/docs/types.ts`, `src/docs/registry.ts`, `src/docs/documented.ts`, `src/docs/render.ts`, `src/docs/routes.ts`, `src/docs/entries/auth.ts`, `src/docs/entries/leave.ts`, `scripts/build-docs.ts`, `docs/api.html`, `AGENTS.md`; modify `src/modules/auth/routes.ts`, `src/modules/leave/routes.ts`, `src/app.ts`, `src/config/env.ts`, `package.json`, `.env.example`, `README.md`; tests under `tests/unit/docs-*.test.ts`, `tests/integration/docs-route.test.ts`.

Core types (implement as specified):

```ts
// src/docs/types.ts
export type HttpMethod = "get" | "post" | "put" | "patch" | "delete";
export interface DocResponse { status: number; description: string; example?: unknown }
export interface EndpointDoc {
  tag: "auth" | "leave" | "line";
  summary: string;
  description?: string;
  auth: "none" | "bearer";
  request?: {
    headers?: Record<string, string>;
    params?: Record<string, string>;   // name -> description
    query?: Record<string, string>;
    body?: { contentType: string; example: unknown };
  };
  responses: DocResponse[];
}
export interface RegisteredEndpoint extends EndpointDoc { method: HttpMethod; path: string } // path is FULL, e.g. /api/v1/auth/login
```

`documented(router, basePath)` returns an object with `get/post/put/patch/delete(path, doc, ...handlers)` that calls the real `router[method](path, ...handlers)` and pushes `{...doc, method, path: basePath + path}` (Express `:id` params documented as `:id`) into the registry (`registerEndpoint`, `listEndpoints()`, `clearRegistryForTests()` not needed — registry is built at module import via router factories, so tests call `createApp()` first). `createAuthRouter`/`createLeaveRouter` gain the base path (`/api/v1/auth`, `/api/v1/leave`) — keep behaviour and middleware order identical (e.g. `limiters.login` before `validateBody`).

- [ ] **B1. Tests first** (unit): `documented` registers the route AND the doc (mini Express app + supertest hits the route; registry contains full path/method); registry rejects a duplicate method+path; `render(endpoints)` output contains each endpoint's method and path, its summary, request body example JSON, every response status and its example JSON, a `curl` snippet containing the full path and (for bearer) an `Authorization: Bearer` header, escapes `<`/`&` in examples (test with `<script>` in an example), has `<meta name="viewport">`, `prefers-color-scheme` styles, and no `http(s)://` external asset references (`<script src`, `<link href`) at all.
- [ ] **B2. Implement** types/registry/documented/render (one self-contained HTML string; inline CSS + minimal JS only for "copy curl" buttons; group by tag with a sticky table of contents; status pill colours for 2xx/4xx/5xx; respects dark mode). Swap `router.<method>` in the two existing routers to `documented(...)` with docs in `src/docs/entries/{auth,leave}.ts` (docs live beside but separate from handlers to keep route files readable; the router file imports its doc constants).
- [ ] **B3. Document the 9 existing endpoints**, using fictional data (phone `0812345678`, UUIDs like `3f2b8c1e-...`, tokens like `eyJhbGciOi...example`). Each has a request example and responses covering every status it can return: login 200/400/401/429, refresh 200/400/401/429, logout 204/400, change-password 204/400/401/422, leave types 200/401, balance 200/401, requests list 200/401, submit 201/400/401/422 (insufficient_balance, invalid_attachment) plus a multipart example, cancel 200/400/401/422. Response examples use the real envelope with `meta.requestId`.
- [ ] **B4. `/docs` route.** `src/docs/routes.ts` exports `createDocsRouter()` mounted at `/docs` (outside `/api/v1`) when `env.DOCS_ENABLED` (new optional env, `z.enum(["true","false"]).default("true")`); it serves the rendered HTML with `content-type: text/html; charset=utf-8`. `/docs` must not be rate limited by the auth limiters and must not require auth. Integration test: 200 HTML containing all registry entries; with `DOCS_ENABLED=false` (build the app with an option or reload env via `parseEnv`) it 404s through the normal error envelope.
- [ ] **B5. Enforcement tests** (`tests/unit/docs-enforcement.test.ts`), as in the spec: (a) scan `src/modules/**/*.ts` text and fail on `/\brouter\.(get|post|put|patch|delete)\(/` (message tells the developer to use `documented`); (b) after `createApp()`, every endpoint has ≥1 2xx response, bearer endpoints have a 401 response, every non-204 example passes an envelope validator (`success` boolean; success has `data` and `meta.requestId` string; error has `error.code` string and `error.message` string and `meta.requestId`), method+path unique; (c) `GET /docs` HTML contains `METHOD path` for every entry; (d) `docs/api.html` equals `render(listEndpoints())` (failure message: "run npm run docs:build").
- [ ] **B6. `scripts/build-docs.ts`** (`npm run docs:build`): imports `createApp` (to populate the registry), writes `docs/api.html`. Run it and commit the output.
- [ ] **B7. `AGENTS.md`** in emp-api (short): project layout, "Adding an endpoint" checklist (use `documented`, write the `doc` with request example + all responses, add tests, `npm run docs:build`, commit `docs/api.html`), real-DB test rules (flag, marker, never point tests at rows you didn't create), and "never modify emp-hr from here". Update README (docs section). Commit.

---

## Task C1: LINE service layer

**Files:** create `src/modules/line/config.ts`, `state.ts`, `client.ts`, `links.ts`, `loginCodes.ts`; modify `src/config/env.ts`, `src/modules/auth/service.ts` (add `loginVerifiedPerson`), `.env.example`; tests `tests/unit/line-state.test.ts`, `tests/unit/line-config.test.ts`, `tests/unit/line-client.test.ts`, `tests/integration/line-links.test.ts`, `tests/integration/line-login-codes.test.ts`, `tests/integration/auth-login-verified.test.ts`.

- [ ] **C1.1 Env + config.** Add optional `LINE_LOGIN_CHANNEL_ID`, `LINE_LOGIN_CHANNEL_SECRET`, `LINE_MESSAGING_ACCESS_TOKEN`, `APP_PUBLIC_BASE_URL` to the env schema (placeholder values starting `replace-with-` count as unset). `getLineConfig(env)` returns `null` unless id, secret and base URL are all set; strips trailing slashes from the base URL; `messagingAccessToken` null when absent. Unit tests for: all set, each required one missing, placeholder, trailing slash. `callbackUrl(config) = ${publicBaseUrl}/api/line/callback`.
- [ ] **C1.2 State.** Port `signState`/`verifyState` exactly (HMAC-SHA256, key = HMAC(EMPLOYEE_APP_JWT_SECRET, "line-oauth-state"), payload `{purpose, personId?, n, exp}` base64url, 10-minute TTL, timing-safe compare). Throw `LineError("invalid_state", ...)`. Unit tests: round-trip link and login; tampered payload; tampered signature; expired (inject `now`); missing/empty token; wrong purpose; malformed base64/JSON; **cross-compat**: a state produced by an inline copy of emp-hr's algorithm (write the reference implementation in the test, byte-for-byte per emp-hr's `lib/line.ts`) verifies in emp-api, and vice versa.
- [ ] **C1.3 Errors.** `LineError(code, message)` with codes `not_configured | invalid_state | line_failed | already_linked | not_linked | invalid_code`, Thai messages copied from emp-hr, and `LINE_ERROR_STATUS` map (503/400/502/409/409/401). Add to the error handler: `LineError` → `AppError` with that status/code (implement by making `LineError extends AppError` with the mapped status so the existing handler needs no change).
- [ ] **C1.4 LINE HTTP client** with injectable fetch: `createLineClient(fetchImpl = fetch)` exposing `buildAuthorizeUrl(config, state)` (URL exactly as emp-hr: response_type=code, client_id, redirect_uri, state, scope `profile openid`, bot_prompt=aggressive) and `fetchProfileForCode(config, code)` (token endpoint form POST then profile GET; every failure → `LineError("line_failed")`). Unit tests with a fake fetch: happy path (assert request URLs, methods, form body fields, bearer header), token endpoint non-OK, missing access_token, profile non-OK, missing userId, optional displayName/pictureUrl → null. `fetch` is never called for real in tests.
- [ ] **C1.5 Links** (`links.ts`, DB): `getStatus`, `linkPerson`, `unlink`, `setNotifyEnabled`, `findPersonByLineUser` ported 1:1. Integration tests against the real DB using marker employees: status when unlinked (`linked:false`, `notifyEnabled:true`, `available` reflects config), link then status, relink same person updates profile, a LINE user already linked to another person → `already_linked`, `setNotifyEnabled` on unlinked → `not_linked`, unlink idempotent, `findPersonByLineUser`. Use LINE user ids like `Utest-<uuid>`; cleanup deletes those `line_links` (cascade on people delete is fine but assert cleanup leaves no rows).
- [ ] **C1.6 Login codes** (`loginCodes.ts`): `createLoginCode`, `consumeLoginCode` ported (32 random bytes hex, SHA-256 stored, 2-min TTL, purge expired on create, delete-returning single use). Integration tests: create→consume returns the person; second consume → `invalid_code`; expired (update `expires_at` into the past) → `invalid_code`; unknown code → `invalid_code`; only the hash is stored (select row, assert `code_hash !== code`); concurrent double-consume (5 parallel) yields exactly one success.
- [ ] **C1.7 `loginVerifiedPerson(personId)`** in `auth/service.ts`, ported from emp-hr (person exists and not anonymized, employment probation/active, else generic `invalid_credentials`; reuses `issueSession`). Integration tests: active → tokens; suspended/terminated/anonymized/no employment/unknown person → identical 401 `invalid_credentials`.
- [ ] Commit per sub-step group; final `npx vitest run` + typecheck green.

---

## Task C2: LINE routes, callback page, docs entries

**Files:** create `src/modules/line/routes.ts`, `callbackPage.ts`, `schema.ts`, `src/docs/entries/line.ts`; modify `src/app.ts`, `README.md`, regenerate `docs/api.html`; tests `tests/integration/line-routes.test.ts`, `tests/integration/line-callback.test.ts`, `tests/unit/line-callback-page.test.ts`.

- [ ] **C2.1 Callback page** (`callbackPage.ts`): port `appDeepLink`, `APP_SCHEME = "vconnect://line"` and the HTML (`returnToAppPage`) from emp-hr `lib/line-route.ts` unchanged in behaviour: escaped HTML, `<meta refresh>`, script `location.replace(JSON.stringify(link) with "<" escaped)`, `cache-control: no-store`, `content-type: text/html; charset=utf-8`, status 200. Unit tests: deep link building, HTML escaping of hostile title/message (`<script>`, quotes), `</script>` not injectable via the deep link.
- [ ] **C2.2 Routes** with `documented(...)`, base `/api/v1/line`: `GET /` `PATCH /` `DELETE /` (Bearer; PATCH body `{ notifyEnabled: boolean }` validated by zod, Thai message), `POST /link-start` (Bearer; `requireLineConfig` → 503 if unconfigured), `POST /login-start` (no auth), `POST /login-exchange` (no auth; body `{ code: /^[0-9a-f]{64}$/ }`, invalid → 400 `invalid_request` "รหัสไม่ถูกต้อง"; success returns the same token payload shape as login; apply the **login limiter** (`limiters.login`-style failed-attempt limiter) to `login-exchange` since it is an unauthenticated credential-like exchange). The LINE client and config are injected via `createLineRouter({ config, client })` so tests pass a stub; `createApp` accepts `AppOptions.line?: { config, client }` (default: real `getLineConfig(env)` and real fetch).
- [ ] **C2.3 Callback route** `GET /api/line/callback` (outside `/api/v1`), same flow as emp-hr: verify `state`; missing `code`/`error` param → `line_failed` "ยกเลิกการเชื่อมต่อ LINE"; exchange code for profile; `link` → `linkPerson` then page `linked?status=ok` titled "เชื่อมต่อ LINE สำเร็จ"; `login` → `findPersonByLineUser`; not found → `login?error=not_linked` page; found → `createLoginCode` → `login?code=<code>`; any `LineError` → error page with its message (`linked?status=error&message=` or `login?error=failed&message=` by purpose); non-LineError → log with request id, generic Thai message, never leak details. This route returns HTML even on errors (never the JSON envelope). Register it in the docs registry too via `documented` (tag `line`, response examples describe the HTML page and give the deep-link outcomes in the description).
- [ ] **C2.4 Tests** (stub client + config; real DB for links/codes; marker employees): link-start/login-start return a URL on `access.line.me` with the expected query and a `state` that `verifyState` accepts (`purpose` link with the caller's id / login); 503 `not_configured` when config is null; 401 without token on Bearer routes; `GET /line` shapes (unlinked and linked); `PATCH` toggles and 409 when unlinked, 400 for non-boolean; `DELETE` then status unlinked; **end-to-end via the app with a stub LINE client**: link-start → take `state` from the URL → `GET /api/line/callback?code=x&state=<state>` → HTML contains `vconnect://line/linked?status=ok` and DB has the link; then login-start → callback → page contains `vconnect://line/login?code=<64 hex>` → `POST login-exchange` with that code → 200 token pair whose access token verifies to the person; reusing the code → 401 `invalid_code`; callback with unknown LINE user → `error=not_linked`; callback with tampered state → error page with `invalid_state` message and no DB writes; callback `?error=access_denied` → error page; LINE client throwing `line_failed` → 200 HTML error page (not JSON); linking a LINE user already linked to another employee → error page mentioning the other-employee message; login-exchange for a since-terminated employee → 401 `invalid_credentials`.
- [ ] **C2.5 Docs.** Add `src/docs/entries/line.ts` entries for all 6 JSON endpoints + the callback (request/response examples with fictional URLs like `https://access.line.me/oauth2/v2.1/authorize?...`, code `9f2c…` 64-hex placeholder). Run `npm run docs:build`; enforcement tests must pass with no changes to them.
- [ ] **C2.6 README** LINE section: flow, env vars, "deploy and register `<APP_PUBLIC_BASE_URL>/api/line/callback` in the LINE Login channel (add alongside emp-hr's)". Commit.

---

## Task D: Final verification

- [ ] `npm run typecheck`, `npm run build`, `npx vitest run` (twice), `npm run test:sweep` prints zero deletions, `npm run db:check` all ✔, `git status` clean, `git ls-files | grep -E '^\.env($|\.test)'` prints nothing, emp-hr `git status` shows nothing new from this work.
- [ ] Start the built server with `.env` (`npm start`), `curl -s localhost:4000/docs | head -c 300`, `curl -s localhost:4000/api/v1/line/login-start -X POST` (expect 503 `not_configured` because `APP_PUBLIC_BASE_URL` is unset — that is the correct result until the user deploys and sets it) then stop the server; confirm port 4000 is free.
- [ ] Dispatch a reviewer (spec compliance, then quality/security) as in phase 1; fix Critical/Important findings.
