# Employee App auth: emp-hr issues its own tokens

The Employee App's domains (attendance, leave, payslips, profile) need a JWT-carried `person_id`, but the credential they authenticate against (the Employee App Credential's bcrypt hash) lives only in this system's `people` table and is never shared out. We decided the Employee App's login therefore happens here: a new endpoint verifies phone + bcrypt password directly against `people`, checks the Employee's employment status, and this system mints both the short-lived access token and the longer-lived refresh token itself, using a shared secret (HS256) rather than a key pair, since the same system that signs also verifies — there is no external signer to hand a private key to.

(An earlier, externally-signed RS256 token model for a Fueling API existed alongside this one; it was removed with the fuel module rebuild on 2026-09-24, see ADR-0010.)

## Consequences

This system now owns Employee App session lifecycle (refresh token issuance, rotation, and revocation) for every Employee App domain. A leaked Employee App refresh token must be revocable server-side without waiting for expiry, so refresh tokens are stored here only as a hash, never in plaintext.
