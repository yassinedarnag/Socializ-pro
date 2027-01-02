-- Agencies: client workspaces on the plan of the agency, a voice for each client, the agency's own brand,
-- personal review links and intake forms.
ALTER TABLE "saas_plans" ADD COLUMN IF NOT EXISTS "max_clients" integer DEFAULT 0 NOT NULL;
UPDATE "saas_plans" SET "max_clients" = CASE "slug" WHEN 'starter' THEN 1 WHEN 'growth' THEN 5 WHEN 'scale' THEN 25 ELSE 0 END WHERE "max_clients" = 0;
ALTER TABLE "workspaces" ADD COLUMN IF NOT EXISTS "billing_workspace_id" text;
ALTER TABLE "workspaces" DROP CONSTRAINT IF EXISTS "workspaces_billing_workspace_id_workspaces_id_fk";
ALTER TABLE "workspaces" ADD CONSTRAINT "workspaces_billing_workspace_id_workspaces_id_fk" FOREIGN KEY ("billing_workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE set null ON UPDATE no action;
CREATE INDEX IF NOT EXISTS "workspaces_billing" ON "workspaces" USING btree ("billing_workspace_id");
ALTER TABLE "customer_brand_kits" ADD COLUMN IF NOT EXISTS "voice_profile" jsonb DEFAULT '{}'::jsonb NOT NULL;
ALTER TABLE "customer_brand_kits" ADD COLUMN IF NOT EXISTS "personas" jsonb DEFAULT '[]'::jsonb NOT NULL;
ALTER TABLE "post_comments" ADD COLUMN IF NOT EXISTS "client_visible" boolean DEFAULT false NOT NULL;
CREATE TABLE IF NOT EXISTS "agency_brands" (
	"workspace_id" text PRIMARY KEY NOT NULL,
	"name" text DEFAULT '' NOT NULL,
	"logo_id" text,
	"color" text DEFAULT '#1c4b80' NOT NULL,
	"domain" text,
	"domain_token" text,
	"domain_verified_at" timestamp with time zone,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
ALTER TABLE "agency_brands" DROP CONSTRAINT IF EXISTS "agency_brands_workspace_id_workspaces_id_fk";
ALTER TABLE "agency_brands" ADD CONSTRAINT "agency_brands_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;
-- Only a proven address is taken. Typing somebody else's domain blocks nobody.
CREATE UNIQUE INDEX IF NOT EXISTS "agency_brands_domain" ON "agency_brands" USING btree ("domain") WHERE "agency_brands"."domain_verified_at" is not null;
CREATE TABLE IF NOT EXISTS "review_links" (
	"id" text PRIMARY KEY NOT NULL,
	"workspace_id" text NOT NULL,
	"name" text NOT NULL,
	"token_hash" text NOT NULL,
	"can_approve" boolean DEFAULT true NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"last_opened_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
ALTER TABLE "review_links" DROP CONSTRAINT IF EXISTS "review_links_workspace_id_workspaces_id_fk";
ALTER TABLE "review_links" ADD CONSTRAINT "review_links_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;
CREATE UNIQUE INDEX IF NOT EXISTS "review_links_token" ON "review_links" USING btree ("token_hash");
CREATE INDEX IF NOT EXISTS "review_links_workspace" ON "review_links" USING btree ("workspace_id");
CREATE TABLE IF NOT EXISTS "client_intakes" (
	"id" text PRIMARY KEY NOT NULL,
	"workspace_id" text NOT NULL,
	"name" text NOT NULL,
	"website_url" text DEFAULT '' NOT NULL,
	"status" text DEFAULT 'received' NOT NULL,
	"token_hash" text,
	"expires_at" timestamp with time zone,
	"answers" jsonb,
	"proposal" jsonb,
	"note" text DEFAULT '' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
ALTER TABLE "client_intakes" DROP CONSTRAINT IF EXISTS "client_intakes_workspace_id_workspaces_id_fk";
ALTER TABLE "client_intakes" ADD CONSTRAINT "client_intakes_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;
CREATE UNIQUE INDEX IF NOT EXISTS "client_intakes_token" ON "client_intakes" USING btree ("token_hash");
CREATE INDEX IF NOT EXISTS "client_intakes_workspace" ON "client_intakes" USING btree ("workspace_id");
