-- AI automation: daily ideas from news and competitors, content from one prompt or link, checks of every draft,
-- an inbox for messages, good times and posts worth repeating.
ALTER TABLE "posts" ADD COLUMN IF NOT EXISTS "quality" jsonb;
ALTER TABLE "posts" ADD COLUMN IF NOT EXISTS "recycled_from" text;
ALTER TABLE "posts" DROP CONSTRAINT IF EXISTS "posts_recycled_from_posts_id_fk";
ALTER TABLE "posts" ADD CONSTRAINT "posts_recycled_from_posts_id_fk" FOREIGN KEY ("recycled_from") REFERENCES "public"."posts"("id") ON DELETE set null ON UPDATE no action;
CREATE INDEX IF NOT EXISTS "posts_recycled_from" ON "posts" USING btree ("recycled_from");
CREATE TABLE IF NOT EXISTS "autopilot_settings" (
	"workspace_id" text PRIMARY KEY NOT NULL,
	"time_zone" text DEFAULT 'UTC' NOT NULL,
	"keywords" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"feeds" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"platforms" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"daily_ideas" integer DEFAULT 0 NOT NULL,
	"to_calendar" boolean DEFAULT false NOT NULL,
	"next_run_at" timestamp with time zone,
	"last_run_at" timestamp with time zone,
	"last_note" text DEFAULT '' NOT NULL,
	"auto_check" boolean DEFAULT false NOT NULL,
	"pass_mark" integer DEFAULT 70 NOT NULL,
	"rules" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"required_text" text DEFAULT '' NOT NULL,
	"auto_recycle" boolean DEFAULT false NOT NULL,
	"next_recycle_at" timestamp with time zone,
	"auto_reply" boolean DEFAULT false NOT NULL,
	"auto_reply_note" text DEFAULT '' NOT NULL,
	"inbox_token_hash" text,
	"reply_url" text DEFAULT '' NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
ALTER TABLE "autopilot_settings" DROP CONSTRAINT IF EXISTS "autopilot_settings_workspace_id_workspaces_id_fk";
ALTER TABLE "autopilot_settings" ADD CONSTRAINT "autopilot_settings_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;
CREATE UNIQUE INDEX IF NOT EXISTS "autopilot_settings_inbox" ON "autopilot_settings" USING btree ("inbox_token_hash");
CREATE INDEX IF NOT EXISTS "autopilot_settings_next" ON "autopilot_settings" USING btree ("next_run_at");
CREATE TABLE IF NOT EXISTS "trend_items" (
	"id" text PRIMARY KEY NOT NULL,
	"workspace_id" text NOT NULL,
	"source" text NOT NULL,
	"title" text NOT NULL,
	"url" text NOT NULL,
	"publisher" text DEFAULT '' NOT NULL,
	"published_at" timestamp with time zone,
	"used_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
ALTER TABLE "trend_items" DROP CONSTRAINT IF EXISTS "trend_items_workspace_id_workspaces_id_fk";
ALTER TABLE "trend_items" ADD CONSTRAINT "trend_items_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;
CREATE UNIQUE INDEX IF NOT EXISTS "trend_items_once" ON "trend_items" USING btree ("workspace_id","url","title");
CREATE TABLE IF NOT EXISTS "post_ideas" (
	"id" text PRIMARY KEY NOT NULL,
	"workspace_id" text NOT NULL,
	"title" text NOT NULL,
	"why" text DEFAULT '' NOT NULL,
	"platform" text NOT NULL,
	"caption" text DEFAULT '' NOT NULL,
	"hashtags" text DEFAULT '' NOT NULL,
	"quality" jsonb,
	"sources" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"status" text DEFAULT 'new' NOT NULL,
	"post_id" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
ALTER TABLE "post_ideas" DROP CONSTRAINT IF EXISTS "post_ideas_workspace_id_workspaces_id_fk";
ALTER TABLE "post_ideas" ADD CONSTRAINT "post_ideas_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;
ALTER TABLE "post_ideas" DROP CONSTRAINT IF EXISTS "post_ideas_post_id_posts_id_fk";
ALTER TABLE "post_ideas" ADD CONSTRAINT "post_ideas_post_id_posts_id_fk" FOREIGN KEY ("post_id") REFERENCES "public"."posts"("id") ON DELETE set null ON UPDATE no action;
CREATE INDEX IF NOT EXISTS "post_ideas_workspace" ON "post_ideas" USING btree ("workspace_id","status","created_at");
CREATE TABLE IF NOT EXISTS "content_packs" (
	"id" text PRIMARY KEY NOT NULL,
	"workspace_id" text NOT NULL,
	"prompt" text DEFAULT '' NOT NULL,
	"source_url" text DEFAULT '' NOT NULL,
	"source_title" text DEFAULT '' NOT NULL,
	"language" text NOT NULL,
	"platforms" jsonb NOT NULL,
	"status" text DEFAULT 'working' NOT NULL,
	"error" text DEFAULT '' NOT NULL,
	"result" jsonb,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
ALTER TABLE "content_packs" DROP CONSTRAINT IF EXISTS "content_packs_workspace_id_workspaces_id_fk";
ALTER TABLE "content_packs" ADD CONSTRAINT "content_packs_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;
CREATE INDEX IF NOT EXISTS "content_packs_workspace" ON "content_packs" USING btree ("workspace_id","created_at");
CREATE TABLE IF NOT EXISTS "inbox_messages" (
	"id" text PRIMARY KEY NOT NULL,
	"workspace_id" text NOT NULL,
	"client_id" text,
	"source" text NOT NULL,
	"channel" text NOT NULL,
	"external_id" text,
	"author" text DEFAULT '' NOT NULL,
	"contact" text DEFAULT '' NOT NULL,
	"link" text DEFAULT '' NOT NULL,
	"body" text NOT NULL,
	"intent" text,
	"urgent" boolean DEFAULT false NOT NULL,
	"reason" text DEFAULT '' NOT NULL,
	"sorted_by" text,
	"reply" text DEFAULT '' NOT NULL,
	"reply_by" text,
	"status" text DEFAULT 'open' NOT NULL,
	"sent_via" text,
	"email_id" text,
	"error" text DEFAULT '' NOT NULL,
	"answered_at" timestamp with time zone,
	"auto_replied" boolean DEFAULT false NOT NULL,
	"claimed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
ALTER TABLE "inbox_messages" DROP CONSTRAINT IF EXISTS "inbox_messages_workspace_id_workspaces_id_fk";
ALTER TABLE "inbox_messages" ADD CONSTRAINT "inbox_messages_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;
ALTER TABLE "inbox_messages" DROP CONSTRAINT IF EXISTS "inbox_messages_client_id_clients_id_fk";
ALTER TABLE "inbox_messages" ADD CONSTRAINT "inbox_messages_client_id_clients_id_fk" FOREIGN KEY ("client_id") REFERENCES "public"."clients"("id") ON DELETE cascade ON UPDATE no action;
CREATE UNIQUE INDEX IF NOT EXISTS "inbox_messages_once" ON "inbox_messages" USING btree ("workspace_id","external_id");
CREATE INDEX IF NOT EXISTS "inbox_messages_workspace" ON "inbox_messages" USING btree ("workspace_id","status","created_at");
CREATE INDEX IF NOT EXISTS "inbox_messages_email" ON "inbox_messages" USING btree ("email_id");
