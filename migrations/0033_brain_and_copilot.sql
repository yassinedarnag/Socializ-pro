-- The own website is watched, drafts learn from results, a form becomes a month of posts, and clients change posts with AI.
ALTER TABLE "customer_brand_kits" ADD COLUMN IF NOT EXISTS "website_facts" jsonb DEFAULT '[]'::jsonb NOT NULL;
ALTER TABLE "review_links" ADD COLUMN IF NOT EXISTS "ai_changes" boolean DEFAULT false NOT NULL;
ALTER TABLE "client_intakes" ADD COLUMN IF NOT EXISTS "auto_start" text DEFAULT '' NOT NULL;
ALTER TABLE "autopilot_settings" ADD COLUMN IF NOT EXISTS "auto_learn" boolean DEFAULT false NOT NULL;
ALTER TABLE "autopilot_settings" ADD COLUMN IF NOT EXISTS "next_learn_at" timestamp with time zone;
ALTER TABLE "autopilot_settings" ADD COLUMN IF NOT EXISTS "learn_note" text DEFAULT '' NOT NULL;
CREATE TABLE IF NOT EXISTS "brand_pages" (
	"id" text PRIMARY KEY NOT NULL,
	"workspace_id" text NOT NULL,
	"url" text NOT NULL,
	"text" jsonb NOT NULL,
	"ideas" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"last_error" text DEFAULT '' NOT NULL,
	"checked_at" timestamp with time zone DEFAULT now() NOT NULL,
	"next_check_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "brand_pages_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE cascade
);
CREATE UNIQUE INDEX IF NOT EXISTS "brand_pages_url" ON "brand_pages" USING btree ("workspace_id","url");
CREATE INDEX IF NOT EXISTS "brand_pages_due" ON "brand_pages" USING btree ("next_check_at");
CREATE TABLE IF NOT EXISTS "brand_updates" (
	"id" text PRIMARY KEY NOT NULL,
	"workspace_id" text NOT NULL,
	"url" text NOT NULL,
	"changes" jsonb NOT NULL,
	"offer_before" text,
	"offer_after" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "brand_updates_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE cascade
);
CREATE INDEX IF NOT EXISTS "brand_updates_workspace" ON "brand_updates" USING btree ("workspace_id","created_at");
CREATE TABLE IF NOT EXISTS "post_versions" (
	"id" text PRIMARY KEY NOT NULL,
	"workspace_id" text NOT NULL,
	"post_id" text NOT NULL,
	"reason" text NOT NULL,
	"by_uid" text DEFAULT '' NOT NULL,
	"note" text DEFAULT '' NOT NULL,
	"before" jsonb NOT NULL,
	"after" jsonb NOT NULL,
	"undone_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "post_versions_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE cascade,
	CONSTRAINT "post_versions_post_id_posts_id_fk" FOREIGN KEY ("post_id") REFERENCES "posts"("id") ON DELETE cascade
);
CREATE INDEX IF NOT EXISTS "post_versions_post" ON "post_versions" USING btree ("post_id","created_at");
CREATE INDEX IF NOT EXISTS "post_versions_workspace" ON "post_versions" USING btree ("workspace_id","created_at");
CREATE TABLE IF NOT EXISTS "calendar_starts" (
	"id" text PRIMARY KEY NOT NULL,
	"workspace_id" text NOT NULL,
	"client_id" text,
	"intake_id" text,
	"name" text NOT NULL,
	"token_hash" text,
	"to_client" boolean DEFAULT false NOT NULL,
	"status" text DEFAULT 'working' NOT NULL,
	"note" text DEFAULT '' NOT NULL,
	"saved" integer DEFAULT 0 NOT NULL,
	"started_at" timestamp with time zone DEFAULT now() NOT NULL,
	"finished_at" timestamp with time zone,
	CONSTRAINT "calendar_starts_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE cascade,
	CONSTRAINT "calendar_starts_client_id_workspaces_id_fk" FOREIGN KEY ("client_id") REFERENCES "workspaces"("id") ON DELETE cascade
);
CREATE INDEX IF NOT EXISTS "calendar_starts_workspace" ON "calendar_starts" USING btree ("workspace_id","started_at");
CREATE INDEX IF NOT EXISTS "calendar_starts_token" ON "calendar_starts" USING btree ("token_hash");
