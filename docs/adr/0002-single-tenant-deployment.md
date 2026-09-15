# Single-tenant deployment, not multi-tenant SaaS

The product brief describes one Owner group managing one company's HR data and website; there's no requirement for multiple companies to share a deployment. We're building this as single-tenant: one deploy serves one Owner group, and no table carries a `tenant_id`/`company_id` partition column. We considered multi-tenant SaaS since it's a common HR-product shape, but rejected it here because it would touch nearly every table and every RLS policy for a requirement nobody asked for.

## Consequences

If multi-tenancy is needed later, it requires a migration adding a tenant column (or scoping key) to every table and rewriting RLS policies — not a config flag.
