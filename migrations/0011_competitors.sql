-- Competitors: who to watch, their public pages, and each version of their text.
CREATE TABLE IF NOT EXISTS "competitors" (
	"id" text PRIMARY KEY NOT NULL,
	"workspace_id" text NOT NULL,
	"name" text NOT NULL,
	"comparison" jsonb,
	"created_at" timestamp DEFAULT now() NOT NULL
);
CREATE TABLE IF NOT EXISTS "competitor_pages" (
	"id" text PRIMARY KEY NOT NULL,
	"workspace_id" text NOT NULL,
	"competitor_id" text NOT NULL,
	"url" text NOT NULL,
	"ideas" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"checked_at" timestamp NOT NULL,
	"next_check_at" timestamp NOT NULL,
	"last_error" text DEFAULT '' NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL
);
CREATE TABLE IF NOT EXISTS "competitor_snapshots" (
	"id" text PRIMARY KEY NOT NULL,
	"workspace_id" text NOT NULL,
	"page_id" text NOT NULL,
	"text" jsonb NOT NULL,
	"changes" jsonb,
	"since_at" timestamp,
	"created_at" timestamp DEFAULT now() NOT NULL
);

ALTER TABLE "competitors" DROP CONSTRAINT IF EXISTS "competitors_workspace_id_workspaces_id_fk";
ALTER TABLE "competitors" ADD CONSTRAINT "competitors_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;
ALTER TABLE "competitor_pages" DROP CONSTRAINT IF EXISTS "competitor_pages_workspace_id_workspaces_id_fk";
ALTER TABLE "competitor_pages" ADD CONSTRAINT "competitor_pages_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;
ALTER TABLE "competitor_pages" DROP CONSTRAINT IF EXISTS "competitor_pages_competitor_id_competitors_id_fk";
ALTER TABLE "competitor_pages" ADD CONSTRAINT "competitor_pages_competitor_id_competitors_id_fk" FOREIGN KEY ("competitor_id") REFERENCES "public"."competitors"("id") ON DELETE cascade ON UPDATE no action;
ALTER TABLE "competitor_snapshots" DROP CONSTRAINT IF EXISTS "competitor_snapshots_workspace_id_workspaces_id_fk";
ALTER TABLE "competitor_snapshots" ADD CONSTRAINT "competitor_snapshots_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;
ALTER TABLE "competitor_snapshots" DROP CONSTRAINT IF EXISTS "competitor_snapshots_page_id_competitor_pages_id_fk";
ALTER TABLE "competitor_snapshots" ADD CONSTRAINT "competitor_snapshots_page_id_competitor_pages_id_fk" FOREIGN KEY ("page_id") REFERENCES "public"."competitor_pages"("id") ON DELETE cascade ON UPDATE no action;

CREATE INDEX IF NOT EXISTS "competitors_workspace" ON "competitors" USING btree ("workspace_id");
CREATE UNIQUE INDEX IF NOT EXISTS "competitor_pages_url" ON "competitor_pages" USING btree ("competitor_id","url");
CREATE INDEX IF NOT EXISTS "competitor_pages_due" ON "competitor_pages" USING btree ("next_check_at");
CREATE INDEX IF NOT EXISTS "competitor_pages_workspace" ON "competitor_pages" USING btree ("workspace_id");
CREATE INDEX IF NOT EXISTS "competitor_snapshots_page" ON "competitor_snapshots" USING btree ("page_id","created_at");
CREATE INDEX IF NOT EXISTS "competitor_snapshots_workspace" ON "competitor_snapshots" USING btree ("workspace_id","created_at");
