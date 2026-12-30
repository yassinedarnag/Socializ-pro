-- Payments, LinkedIn publishing, approval links.
-- Written to be safe on databases that already received these through `db:push`.
ALTER TABLE "workspaces" ADD COLUMN IF NOT EXISTS "approval_board_token" text;
ALTER TABLE "approvals" ADD COLUMN IF NOT EXISTS "entity_type" text;
ALTER TABLE "approvals" ADD COLUMN IF NOT EXISTS "entity_id" text;
ALTER TABLE "posts" ADD COLUMN IF NOT EXISTS "approved_at" timestamp;
ALTER TABLE "posts" ADD COLUMN IF NOT EXISTS "publish_started_at" timestamp;
ALTER TABLE "posts" ADD COLUMN IF NOT EXISTS "published_at" timestamp;
ALTER TABLE "posts" ADD COLUMN IF NOT EXISTS "external_post_id" text;
ALTER TABLE "posts" ADD COLUMN IF NOT EXISTS "published_url" text;
ALTER TABLE "posts" ADD COLUMN IF NOT EXISTS "publish_error" text;
ALTER TABLE "workspace_subscriptions" ADD COLUMN IF NOT EXISTS "stripe_customer_id" text;
ALTER TABLE "workspace_subscriptions" ADD COLUMN IF NOT EXISTS "stripe_subscription_id" text;

CREATE TABLE IF NOT EXISTS "social_connections" (
	"id" text PRIMARY KEY NOT NULL,
	"workspace_id" text NOT NULL,
	"platform" text NOT NULL,
	"external_id" text NOT NULL,
	"display_name" text DEFAULT '' NOT NULL,
	"access_token_enc" text NOT NULL,
	"expires_at" timestamp NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);

ALTER TABLE "social_connections" DROP CONSTRAINT IF EXISTS "social_connections_workspace_id_workspaces_id_fk";
ALTER TABLE "social_connections" ADD CONSTRAINT "social_connections_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;
