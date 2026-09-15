# Use Supabase Auth with a synthetic email, not a custom auth table

Owner/Admin accounts must log in with username + password, but the product also wants a real Contact Email per account, and Supabase Auth's primitives (password hashing, sessions, refresh tokens, rate limiting) are keyed on an `email` column. We map each username to a synthetic, never-emailed address (e.g. `username@internal.local`) stored as that account's Supabase Auth email, and keep the real Contact Email as a separate profile field. We chose this over rolling a fully custom auth table so we don't have to reimplement password hashing, session/JWT handling, and rate limiting ourselves.

## Consequences

Supabase's built-in password-reset-by-email flow targets the synthetic address, not Contact Email — password reset is Owner-driven in phase 1 (see decisions log in CONTEXT.md) until a custom reset flow is built.
