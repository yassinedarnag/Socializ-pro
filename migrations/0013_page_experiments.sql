-- Page tests: two versions of a landing page, shown to visitors at the same time.
CREATE TABLE IF NOT EXISTS "page_experiments" (
	"id" text PRIMARY KEY NOT NULL,
	"workspace_id" text NOT NULL,
	"page_id" text NOT NULL,
	"idea" text DEFAULT '' NOT NULL,
	"status" text DEFAULT 'draft' NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"base_version" integer NOT NULL,
	"control" jsonb NOT NULL,
	"variant" jsonb NOT NULL,
	"lift" integer DEFAULT 50 NOT NULL,
	"base_rate" double precision,
	"visits_needed" integer,
	"started_at" timestamp,
	"ended_at" timestamp,
	"result" jsonb,
	"applied_at" timestamp,
	"created_at" timestamp DEFAULT now() NOT NULL
);
ALTER TABLE "web_visits" ADD COLUMN IF NOT EXISTS "experiment_id" text;
ALTER TABLE "web_visits" ADD COLUMN IF NOT EXISTS "page_version" text;

ALTER TABLE "page_experiments" DROP CONSTRAINT IF EXISTS "page_experiments_workspace_id_workspaces_id_fk";
ALTER TABLE "page_experiments" ADD CONSTRAINT "page_experiments_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;
ALTER TABLE "page_experiments" DROP CONSTRAINT IF EXISTS "page_experiments_page_id_landing_pages_id_fk";
ALTER TABLE "page_experiments" ADD CONSTRAINT "page_experiments_page_id_landing_pages_id_fk" FOREIGN KEY ("page_id") REFERENCES "public"."landing_pages"("id") ON DELETE cascade ON UPDATE no action;
ALTER TABLE "web_visits" DROP CONSTRAINT IF EXISTS "web_visits_experiment_id_page_experiments_id_fk";
ALTER TABLE "web_visits" ADD CONSTRAINT "web_visits_experiment_id_page_experiments_id_fk" FOREIGN KEY ("experiment_id") REFERENCES "public"."page_experiments"("id") ON DELETE set null ON UPDATE no action;

CREATE INDEX IF NOT EXISTS "page_experiments_workspace" ON "page_experiments" USING btree ("workspace_id","created_at");
CREATE UNIQUE INDEX IF NOT EXISTS "page_experiments_one_open" ON "page_experiments" USING btree ("page_id") WHERE status in ('draft', 'running');
CREATE INDEX IF NOT EXISTS "web_visits_experiment" ON "web_visits" USING btree ("experiment_id","page_version","created_at");
