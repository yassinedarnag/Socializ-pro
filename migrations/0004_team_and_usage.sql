-- Team sign-in by invitation, post comments, cancellation date, one usage row per month.
ALTER TABLE "workspace_members" ADD COLUMN IF NOT EXISTS "invite_token_hash" text;
ALTER TABLE "workspace_members" ADD COLUMN IF NOT EXISTS "invite_expires_at" timestamp;
CREATE UNIQUE INDEX IF NOT EXISTS "workspace_members_invite" ON "workspace_members" USING btree ("invite_token_hash");

ALTER TABLE "workspace_subscriptions" ADD COLUMN IF NOT EXISTS "cancels_on" timestamp;

CREATE TABLE IF NOT EXISTS "post_comments" (
	"id" text PRIMARY KEY NOT NULL,
	"workspace_id" text NOT NULL,
	"post_id" text NOT NULL,
	"author_uid" text NOT NULL,
	"author_name" text NOT NULL,
	"body" text NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL
);
ALTER TABLE "post_comments" DROP CONSTRAINT IF EXISTS "post_comments_workspace_id_workspaces_id_fk";
ALTER TABLE "post_comments" ADD CONSTRAINT "post_comments_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;
ALTER TABLE "post_comments" DROP CONSTRAINT IF EXISTS "post_comments_post_id_posts_id_fk";
ALTER TABLE "post_comments" ADD CONSTRAINT "post_comments_post_id_posts_id_fk" FOREIGN KEY ("post_id") REFERENCES "public"."posts"("id") ON DELETE cascade ON UPDATE no action;
CREATE INDEX IF NOT EXISTS "post_comments_post" ON "post_comments" USING btree ("post_id","created_at");

-- Two requests at the start of a month could create two usage rows. Add them up into the first one.
UPDATE "workspace_usage_monthly" u SET
	"posts_created" = t.posts_created, "posts_scheduled" = t.posts_scheduled, "ai_credits_used" = t.ai_credits_used, "ai_cost_usd" = t.ai_cost_usd,
	"images_generated" = t.images_generated, "videos_generated" = t.videos_generated, "leads_captured" = t.leads_captured
FROM (
	SELECT min("id") AS id, sum("posts_created") AS posts_created, sum("posts_scheduled") AS posts_scheduled, sum("ai_credits_used") AS ai_credits_used,
		sum("ai_cost_usd") AS ai_cost_usd, sum("images_generated") AS images_generated, sum("videos_generated") AS videos_generated, sum("leads_captured") AS leads_captured
	FROM "workspace_usage_monthly" GROUP BY "workspace_id", "period_ym" HAVING count(*) > 1
) t WHERE u."id" = t.id;
DELETE FROM "workspace_usage_monthly" u USING "workspace_usage_monthly" k
	WHERE k."workspace_id" = u."workspace_id" AND k."period_ym" = u."period_ym" AND k."id" < u."id";
CREATE UNIQUE INDEX IF NOT EXISTS "workspace_usage_monthly_unique" ON "workspace_usage_monthly" USING btree ("workspace_id","period_ym");
