# MULTIVERSE ADVANCE — Architecture & Self-Hosting Guide

## Overview
MULTIVERSE ADVANCE is an AI Business Operating System (BOS) featuring 18 integrated operational modules, hierarchical shared-model AI employees, controlled human approval gates, and a double-entry PostgreSQL accounting ledger.

## Stack
- **Frontend**: React 19, Vite, Tailwind CSS v4, TypeScript
- **Backend**: Express (`server.ts`) serving both `/api/*` and the Vite client
- **Database**: Cloud SQL PostgreSQL (38 normalized tables via Drizzle ORM in `src/db/schema.ts`)
- **Authentication**: Firebase Authentication (Google Sign-In) with cryptographic Bearer token verification on every protected API endpoint (`src/middleware/auth.ts`)
- **AI Execution**: Server-side `@google/genai` Interactions API using shared models (`gemini-helium`, `gemini-3.5-flash-lite`, `gemini-4-hydrogen`) with `store: false`

## Environment Variables (Server-Side Only)
Never place secrets or API key inputs in browser UI code.
- `SQL_HOST`, `SQL_DB_NAME`, `SQL_USER`, `SQL_PASSWORD` (runtime DB pool)
- `SQL_ADMIN_USER`, `SQL_ADMIN_PASSWORD` (schema push via `drizzle-kit`)
- Accounts, payments, LinkedIn and secret bindings: see `.env.example` and `docs/LAUNCH_CHECKLIST.md`
- `GEMINI_API_KEY` (server-side AI command center, task execution, agent memos, content writer)

## Database Schema & Migrations
1. Edit `src/db/schema.ts`.
2. Add the matching SQL as the next file in `migrations/` and run `npm run db:migrate`. Use `npm run db:push` only to create a new, empty database.
3. Verify tables via `information_schema.columns WHERE table_schema = 'public'`.

## Tests
- `npm test` runs the unit tests.
- `npm run test:integration` runs the real server against an empty PostgreSQL database whose name contains `test`, with fake Stripe and LinkedIn servers. Push the schema to it first.

## Backups & Recovery
- Owners can download a workspace JSON snapshot directly from **18 · Settings → Export JSON Backup** (`GET /api/export/workspace`).
- For production PostgreSQL backups, enable automated daily snapshots and point-in-time recovery (PITR) in Cloud SQL or schedule `pg_dump` to encrypted object storage.

## Security Model
- Every `/api/*` route except the public ones (health, sign-in, lead form, approval board, signed webhooks) requires a session via `requireAuth`.
- Customer accounts can only call `/api/customer/*` and a few session routes (`enforceProductAccess`).
- A workspace can name a server secret only for a host the operator paired it with in `TENANT_SECRET_BINDINGS`.
- Every query verifies `workspaces.owner_uid === req.user.uid` so customer SaaS workspaces remain strictly isolated.
- Sensitive operations (`budget_spend`, `contract`, `legal_compliance`, `publishing`, or runs `>= $1,000`) automatically trigger a Human Approval Gate.
- Audit logs record workspace initialization, approvals, task runs, journal postings, and backups.

## Optional External Open-Source Integrations
These services are **not** bundled inside the preview container and appear honestly as `not_connected` until configured:
- **Ollama**: Self-hosted local LLM inference endpoint
- **n8n**: External automation runner & webhook orchestrator
- **ERPNext**: Recommended for regulated local tax/VAT filing and statutory financial statements
- **Postiz**: Self-hosted social media scheduling/publishing bridge
- **MinIO / S3**: Binary media object storage
- **Redis**: Distributed job queue (PostgreSQL row locking via `tasks.locked_by` is active by default)

## Current Limitations
- Binary image and video rendering are not connected; Content Studio generates text assets, image prompts, and video scripts.
- Direct publishing covers text posts to a LinkedIn personal profile. Other networks and the social inbox are not connected.
- The built-in double-entry ledger is intended for operational tracking and reconciled trial balances rather than statutory tax submission.
