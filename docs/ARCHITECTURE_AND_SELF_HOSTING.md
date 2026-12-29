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
- `GEMINI_API_KEY` (server-side AI command center, task execution, agent memos, content writer)

## Database Schema & Migrations
1. Edit `src/db/schema.ts`.
2. Push changes using `npx drizzle-kit push --config=src/db/drizzle.config.ts --force` (or AI Studio's `UpdateSchema` action).
3. Verify tables via `information_schema.columns WHERE table_schema = 'public'`.

## Backups & Recovery
- Owners can download a workspace JSON snapshot directly from **18 · Settings → Export JSON Backup** (`GET /api/export/workspace`).
- For production PostgreSQL backups, enable automated daily snapshots and point-in-time recovery (PITR) in Cloud SQL or schedule `pg_dump` to encrypted object storage.

## Security Model
- Every `/api/*` route (except public `/api/health`) requires a valid Firebase ID token via `requireAuth`.
- Every query verifies `workspaces.owner_uid === req.user.uid` so customer SaaS workspaces remain strictly isolated.
- Sensitive operations (`budget_spend`, `contract`, `legal_compliance`, `publishing`, or runs `>= $1,000`) automatically trigger a Human Approval Gate.
- Audit logs record workspace initialization, approvals, task runs, journal postings, and backups.

## Optional External Open-Source Integrations
These services are **not** bundled inside the preview container and appear honestly as `not_connected` until configured:
- **Ollama**: Self-hosted local LLM inference endpoint
- **n8n**: External automation runner & webhook orchestrator
- **ERPNext**: Recommended for regulated local tax/VAT filing and statutory financial statements
- **Postiz**: Self-hosted social media scheduling/publishing bridge (until connected, posts remain `manual_draft`)
- **MinIO / S3**: Binary media object storage
- **Redis**: Distributed job queue (PostgreSQL row locking via `tasks.locked_by` is active by default)

## Current Limitations
- Binary image and video rendering are not connected; Content Studio generates text assets, image prompts, and video scripts.
- Direct social media API publishing and unified social inbox sync require official platform OAuth credentials or Postiz.
- The built-in double-entry ledger is intended for operational tracking and reconciled trial balances rather than statutory tax submission.
