# Virelantic

Multi-tenant SaaS for running website + AI-search optimization as a service, using governed AI agents. Humans keep strategy, client relationships, and approval of consequential actions; agents do the repeatable analysis and drafting.

## Status

Phase 1 revenue-loop scaffold active. The complete, audited specification lives in [`docs/`](./docs) and is the source of truth. The visual/UX target is [`design/matrix-console.jsx`](./design/matrix-console.jsx).

Current implementation includes the authenticated Next.js application shell, environment validation, Better Auth route wiring, Drizzle schema/migrations, workspace-scoped tenant helpers, versioned scoring/priority/service-plan definitions, lead/client/website workflow, deterministic Phase 1 audit execution, immutable audit snapshots, report preview, and tests. Phase 1 does not implement billing, subscriptions, agents, third-party workflows, public report links, background automation, or external EXECUTE behavior.

## Stack

Next.js (App Router) - TypeScript - Tailwind + shadcn/ui - Neon Postgres + Drizzle - Better Auth - Vercel-ready infrastructure - Vitest now, Playwright for later critical browser flows - pnpm.

## Getting started

Service payments default to disabled. The [production payment launch runbook](./docs/service-payments-production.md) documents migration 0026, separate test/live credentials, merchant and webhook readiness checks, and the owner approvals required before live activation. The [test pilot guide](./docs/service-payments-test-mode.md) covers sandbox acceptance. Managed service fees remain separate from future SaaS billing.

```bash
corepack pnpm install
cp .env.example .env.local        # then fill in values - see ENVIRONMENT-SETUP.md
corepack pnpm db:migrate          # apply Drizzle migrations after DATABASE_URL is set
corepack pnpm dev                 # http://localhost:3000
```

On first sign-in, use the workspace setup screen to create the initial owner workspace membership. Membership bootstrap is intentionally narrow: the app sets only the authenticated Better Auth `user_id` in transaction-local database context to discover that user's active memberships. Normal tenant operations then switch to the resolved workspace context and workspace RLS.

Useful checks:

```bash
corepack pnpm verify              # lint, typecheck, unit tests, migration check
corepack pnpm build               # production build
```

## Documentation

- `docs/19`-`29` - software/product implementation (authoritative; 25-29 override generic descriptions in 19-23)
- `docs/01`-`18` - service-business operations, templates, and policy
- `docs/24` - public pricing reference
- `ENVIRONMENT-SETUP.md` - accounts, environment variables, and secret-handling rules

## Core principles (non-negotiable)

- **Tenant isolation is defense-in-depth** (workspace_id + server-derived context + Postgres RLS) and is deployment-blocking.
- **Agent permissions:** OBSERVE / PREPARE / EXECUTE. External EXECUTE is deny-by-default, feature-flagged, and verified.
- **External content is untrusted data** and can never change system policy, permissions, or scope.
- **Verification is separate from execution** - a successful write API call is not "done."
- **Deterministic scoring and prioritization** come from versioned rules in `docs/26`-`27`, never invented by a model.

## Build order

Phase 1 implements the first internal revenue slice: **Lead -> Client -> Website -> Audit -> Report**. Later phases add agents, monitoring, integrations, opportunities, approvals, and EXECUTE actions per the phase plan.
