-- Saved what-if calculations, and the real numbers from before a plan started.
CREATE TABLE IF NOT EXISTS "what_if_plans" (
	"id" text PRIMARY KEY NOT NULL,
	"workspace_id" text NOT NULL,
	"name" text NOT NULL,
	"changes" jsonb NOT NULL,
	"typed" jsonb NOT NULL,
	"base" jsonb NOT NULL,
	"result" jsonb NOT NULL,
	"started_in" text,
	"measured_before" jsonb,
	"created_at" timestamp DEFAULT now() NOT NULL
);
ALTER TABLE "what_if_plans" DROP CONSTRAINT IF EXISTS "what_if_plans_workspace_id_workspaces_id_fk";
ALTER TABLE "what_if_plans" ADD CONSTRAINT "what_if_plans_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;
CREATE INDEX IF NOT EXISTS "what_if_plans_workspace" ON "what_if_plans" USING btree ("workspace_id","created_at");
