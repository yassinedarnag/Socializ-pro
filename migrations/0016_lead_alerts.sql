-- Plan texts: earlier versions promised channels, routing and exclusive tools that do not exist. Texts the owner changed stay.
UPDATE "saas_plans" SET "features" = '["All tools included", "Room for about one post a day"]'
WHERE "id" = 'plan-starter' AND "features" = '["30 scheduled social posts per month", "AI Brand Kit & 7-day growth planner", "300 AI copy & hook credits per month", "Leads inbox & campaign ROI tracker"]'::jsonb;
UPDATE "saas_plans" SET "features" = '["All tools included", "More posts, AI credits and emails", "Room for a small team"]'
WHERE "id" = 'plan-growth' AND "features" IN (
	'["120 social posts per month across 8 channels", "Website auto-onboarding & multi-format ads", "1,200 AI copy, script & visual brief credits", "Full ROAS / CPL profit attribution per channel"]'::jsonb,
	'["120 social posts per month", "Website auto-onboarding & multi-format ads", "1,200 AI copy, script & visual brief credits", "Full ROAS / CPL profit attribution per channel"]'::jsonb);
UPDATE "saas_plans" SET "features" = '["All tools included", "The most posts, AI credits and emails", "Room for a larger team"]'
WHERE "id" = 'plan-scale' AND "features" IN (
	'["500 posts per month across 25 channels", "5,000 AI generation credits per month", "20 team seats with role permissions", "Priority routing & dedicated AI budget guardrails"]'::jsonb,
	'["500 posts per month", "5,000 AI generation credits per month", "Larger monthly AI budget"]'::jsonb);

-- Emails to a team member when someone fills in a form. Each person turns them on for themselves.
CREATE TABLE IF NOT EXISTS "lead_alerts" (
	"workspace_id" text NOT NULL,
	"uid" text NOT NULL,
	"email" text NOT NULL,
	"token" text NOT NULL,
	"enabled" boolean DEFAULT true NOT NULL,
	"confirmed_at" timestamp,
	"stop_reason" text,
	"updated_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "lead_alerts_workspace_id_uid_pk" PRIMARY KEY("workspace_id","uid")
);
ALTER TABLE "lead_alerts" DROP CONSTRAINT IF EXISTS "lead_alerts_workspace_id_workspaces_id_fk";
ALTER TABLE "lead_alerts" ADD CONSTRAINT "lead_alerts_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;
ALTER TABLE "lead_alerts" DROP CONSTRAINT IF EXISTS "lead_alerts_uid_users_uid_fk";
ALTER TABLE "lead_alerts" ADD CONSTRAINT "lead_alerts_uid_users_uid_fk" FOREIGN KEY ("uid") REFERENCES "public"."users"("uid") ON DELETE cascade ON UPDATE no action;
CREATE UNIQUE INDEX IF NOT EXISTS "lead_alerts_token" ON "lead_alerts" USING btree ("token");

-- For an alert: the history entries (new lead, wrote again) it tells about.
ALTER TABLE "email_messages" ADD COLUMN IF NOT EXISTS "event_ids" jsonb;
CREATE INDEX IF NOT EXISTS "email_messages_address" ON "email_messages" USING btree ("email","kind");
