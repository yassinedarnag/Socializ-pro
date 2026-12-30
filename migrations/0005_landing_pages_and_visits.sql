-- Landing pages, and visits that connect a page, a post or a campaign to a lead.
CREATE TABLE IF NOT EXISTS "landing_pages" (
	"id" text PRIMARY KEY NOT NULL,
	"workspace_id" text NOT NULL,
	"slug" text NOT NULL,
	"name" text NOT NULL,
	"draft" jsonb NOT NULL,
	"live" jsonb,
	"version" integer DEFAULT 1 NOT NULL,
	"live_version" integer,
	"published_at" timestamp,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);

CREATE TABLE IF NOT EXISTS "web_visits" (
	"id" text PRIMARY KEY NOT NULL,
	"workspace_id" text NOT NULL,
	"kind" text NOT NULL,
	"page_id" text,
	"post_id" text,
	"client_id" text,
	"channel" text NOT NULL,
	"medium" text DEFAULT '' NOT NULL,
	"campaign" text DEFAULT '' NOT NULL,
	"submitted_at" timestamp,
	"created_at" timestamp DEFAULT now() NOT NULL
);

ALTER TABLE "landing_pages" DROP CONSTRAINT IF EXISTS "landing_pages_workspace_id_workspaces_id_fk";
ALTER TABLE "landing_pages" ADD CONSTRAINT "landing_pages_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;
ALTER TABLE "web_visits" DROP CONSTRAINT IF EXISTS "web_visits_workspace_id_workspaces_id_fk";
ALTER TABLE "web_visits" ADD CONSTRAINT "web_visits_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;
ALTER TABLE "web_visits" DROP CONSTRAINT IF EXISTS "web_visits_page_id_landing_pages_id_fk";
ALTER TABLE "web_visits" ADD CONSTRAINT "web_visits_page_id_landing_pages_id_fk" FOREIGN KEY ("page_id") REFERENCES "public"."landing_pages"("id") ON DELETE set null ON UPDATE no action;
ALTER TABLE "web_visits" DROP CONSTRAINT IF EXISTS "web_visits_post_id_posts_id_fk";
ALTER TABLE "web_visits" ADD CONSTRAINT "web_visits_post_id_posts_id_fk" FOREIGN KEY ("post_id") REFERENCES "public"."posts"("id") ON DELETE set null ON UPDATE no action;
ALTER TABLE "web_visits" DROP CONSTRAINT IF EXISTS "web_visits_client_id_clients_id_fk";
ALTER TABLE "web_visits" ADD CONSTRAINT "web_visits_client_id_clients_id_fk" FOREIGN KEY ("client_id") REFERENCES "public"."clients"("id") ON DELETE set null ON UPDATE no action;

CREATE UNIQUE INDEX IF NOT EXISTS "landing_pages_slug" ON "landing_pages" USING btree ("slug");
CREATE INDEX IF NOT EXISTS "landing_pages_workspace" ON "landing_pages" USING btree ("workspace_id");
CREATE INDEX IF NOT EXISTS "web_visits_period" ON "web_visits" USING btree ("workspace_id","created_at");
CREATE INDEX IF NOT EXISTS "web_visits_client" ON "web_visits" USING btree ("client_id");
