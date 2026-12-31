-- Forecasts as they were made, so they can be compared with what really happened.
CREATE TABLE IF NOT EXISTS "forecast_snapshots" (
	"id" text PRIMARY KEY NOT NULL,
	"workspace_id" text NOT NULL,
	"made_in" text NOT NULL,
	"metric" text NOT NULL,
	"target_ym" text NOT NULL,
	"low" double precision NOT NULL,
	"likely" double precision NOT NULL,
	"high" double precision NOT NULL,
	"method" text NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL
);
ALTER TABLE "forecast_snapshots" DROP CONSTRAINT IF EXISTS "forecast_snapshots_workspace_id_workspaces_id_fk";
ALTER TABLE "forecast_snapshots" ADD CONSTRAINT "forecast_snapshots_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;
CREATE UNIQUE INDEX IF NOT EXISTS "forecast_snapshots_unique" ON "forecast_snapshots" USING btree ("workspace_id","made_in","metric","target_ym");
