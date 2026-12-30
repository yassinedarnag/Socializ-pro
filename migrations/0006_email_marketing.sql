-- Email marketing: consent, sender details, campaigns, and the send queue.
DO $$ BEGIN
	IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'saas_plans' AND column_name = 'max_emails_per_month') THEN
		ALTER TABLE "saas_plans" ADD COLUMN "max_emails_per_month" integer DEFAULT 1000 NOT NULL;
		UPDATE "saas_plans" SET "max_emails_per_month" = 5000 WHERE "slug" = 'growth';
		UPDATE "saas_plans" SET "max_emails_per_month" = 25000 WHERE "slug" = 'scale';
	END IF;
END $$;

CREATE TABLE IF NOT EXISTS "contact_consents" (
	"id" text PRIMARY KEY NOT NULL,
	"workspace_id" text NOT NULL,
	"email" text NOT NULL,
	"status" text NOT NULL,
	"source" text NOT NULL,
	"evidence" text NOT NULL,
	"confirm_token" text,
	"consented_at" timestamp,
	"ended_at" timestamp,
	"created_at" timestamp DEFAULT now() NOT NULL
);
CREATE TABLE IF NOT EXISTS "email_settings" (
	"workspace_id" text PRIMARY KEY NOT NULL,
	"sender_name" text NOT NULL,
	"reply_to" text NOT NULL,
	"postal_address" text NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
CREATE TABLE IF NOT EXISTS "email_campaigns" (
	"id" text PRIMARY KEY NOT NULL,
	"workspace_id" text NOT NULL,
	"name" text NOT NULL,
	"link_key" text NOT NULL,
	"audience" text NOT NULL,
	"content" jsonb NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"status" text DEFAULT 'draft' NOT NULL,
	"test_mode" boolean DEFAULT false NOT NULL,
	"stop_reason" text,
	"send_at" timestamp,
	"started_at" timestamp,
	"finished_at" timestamp,
	"created_at" timestamp DEFAULT now() NOT NULL
);
CREATE TABLE IF NOT EXISTS "email_messages" (
	"id" text PRIMARY KEY NOT NULL,
	"workspace_id" text NOT NULL,
	"kind" text NOT NULL,
	"campaign_id" text,
	"client_id" text,
	"email" text NOT NULL,
	"name" text DEFAULT '' NOT NULL,
	"status" text DEFAULT 'queued' NOT NULL,
	"attempts" integer DEFAULT 0 NOT NULL,
	"next_attempt_at" timestamp DEFAULT now() NOT NULL,
	"provider_id" text,
	"error" text,
	"sent_at" timestamp,
	"unsubscribed_at" timestamp,
	"created_at" timestamp DEFAULT now() NOT NULL
);

ALTER TABLE "contact_consents" DROP CONSTRAINT IF EXISTS "contact_consents_workspace_id_workspaces_id_fk";
ALTER TABLE "contact_consents" ADD CONSTRAINT "contact_consents_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;
ALTER TABLE "email_settings" DROP CONSTRAINT IF EXISTS "email_settings_workspace_id_workspaces_id_fk";
ALTER TABLE "email_settings" ADD CONSTRAINT "email_settings_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;
ALTER TABLE "email_campaigns" DROP CONSTRAINT IF EXISTS "email_campaigns_workspace_id_workspaces_id_fk";
ALTER TABLE "email_campaigns" ADD CONSTRAINT "email_campaigns_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;
ALTER TABLE "email_messages" DROP CONSTRAINT IF EXISTS "email_messages_workspace_id_workspaces_id_fk";
ALTER TABLE "email_messages" ADD CONSTRAINT "email_messages_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;
ALTER TABLE "email_messages" DROP CONSTRAINT IF EXISTS "email_messages_campaign_id_email_campaigns_id_fk";
ALTER TABLE "email_messages" ADD CONSTRAINT "email_messages_campaign_id_email_campaigns_id_fk" FOREIGN KEY ("campaign_id") REFERENCES "public"."email_campaigns"("id") ON DELETE cascade ON UPDATE no action;
ALTER TABLE "email_messages" DROP CONSTRAINT IF EXISTS "email_messages_client_id_clients_id_fk";
ALTER TABLE "email_messages" ADD CONSTRAINT "email_messages_client_id_clients_id_fk" FOREIGN KEY ("client_id") REFERENCES "public"."clients"("id") ON DELETE set null ON UPDATE no action;

CREATE UNIQUE INDEX IF NOT EXISTS "contact_consents_unique" ON "contact_consents" USING btree ("workspace_id","email");
CREATE UNIQUE INDEX IF NOT EXISTS "contact_consents_token" ON "contact_consents" USING btree ("confirm_token");
CREATE UNIQUE INDEX IF NOT EXISTS "email_campaigns_link" ON "email_campaigns" USING btree ("workspace_id","link_key");
CREATE INDEX IF NOT EXISTS "email_campaigns_due" ON "email_campaigns" USING btree ("status","send_at");
CREATE UNIQUE INDEX IF NOT EXISTS "email_messages_once" ON "email_messages" USING btree ("campaign_id","email");
CREATE UNIQUE INDEX IF NOT EXISTS "email_messages_provider" ON "email_messages" USING btree ("provider_id");
CREATE INDEX IF NOT EXISTS "email_messages_queue" ON "email_messages" USING btree ("status","next_attempt_at");
CREATE INDEX IF NOT EXISTS "email_messages_workspace" ON "email_messages" USING btree ("workspace_id","created_at");
