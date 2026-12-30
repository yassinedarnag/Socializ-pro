-- Business Health (daily checks, limits) and Opportunity Radar (actions linked to a customer).
CREATE TABLE IF NOT EXISTS "health_snapshots" (
	"id" text PRIMARY KEY NOT NULL,
	"workspace_id" text NOT NULL,
	"day" text NOT NULL,
	"checks" jsonb NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL
);

CREATE TABLE IF NOT EXISTS "health_limits" (
	"workspace_id" text PRIMARY KEY NOT NULL,
	"lead_wait_days" integer NOT NULL,
	"post_gap_days" integer NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);

ALTER TABLE "business_actions" ADD COLUMN IF NOT EXISTS "client_id" text;

ALTER TABLE "health_snapshots" DROP CONSTRAINT IF EXISTS "health_snapshots_workspace_id_workspaces_id_fk";
ALTER TABLE "health_snapshots" ADD CONSTRAINT "health_snapshots_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;
ALTER TABLE "health_limits" DROP CONSTRAINT IF EXISTS "health_limits_workspace_id_workspaces_id_fk";
ALTER TABLE "health_limits" ADD CONSTRAINT "health_limits_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;
ALTER TABLE "business_actions" DROP CONSTRAINT IF EXISTS "business_actions_client_id_clients_id_fk";
ALTER TABLE "business_actions" ADD CONSTRAINT "business_actions_client_id_clients_id_fk" FOREIGN KEY ("client_id") REFERENCES "public"."clients"("id") ON DELETE set null ON UPDATE no action;

CREATE UNIQUE INDEX IF NOT EXISTS "health_snapshots_unique" ON "health_snapshots" USING btree ("workspace_id","day");
