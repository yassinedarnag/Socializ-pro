-- Reviews: public review links, private review requests, and reviews.
CREATE TABLE IF NOT EXISTS "review_settings" (
	"workspace_id" text PRIMARY KEY NOT NULL,
	"links" jsonb NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
CREATE TABLE IF NOT EXISTS "review_requests" (
	"client_id" text PRIMARY KEY NOT NULL,
	"workspace_id" text NOT NULL,
	"token" text NOT NULL,
	"asked_at" timestamp,
	"asked_via" text,
	"created_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "review_requests_token_unique" UNIQUE("token")
);
CREATE TABLE IF NOT EXISTS "customer_reviews" (
	"id" text PRIMARY KEY NOT NULL,
	"workspace_id" text NOT NULL,
	"client_id" text,
	"source" text NOT NULL,
	"rating" integer NOT NULL,
	"body" text DEFAULT '' NOT NULL,
	"author_name" text DEFAULT '' NOT NULL,
	"reviewed_on" text NOT NULL,
	"may_publish" boolean DEFAULT false NOT NULL,
	"show_on_pages" boolean DEFAULT false NOT NULL,
	"reply" text DEFAULT '' NOT NULL,
	"answered_at" timestamp,
	"created_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "customer_reviews_client_id_unique" UNIQUE("client_id")
);

ALTER TABLE "review_settings" DROP CONSTRAINT IF EXISTS "review_settings_workspace_id_workspaces_id_fk";
ALTER TABLE "review_settings" ADD CONSTRAINT "review_settings_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;
ALTER TABLE "review_requests" DROP CONSTRAINT IF EXISTS "review_requests_client_id_clients_id_fk";
ALTER TABLE "review_requests" ADD CONSTRAINT "review_requests_client_id_clients_id_fk" FOREIGN KEY ("client_id") REFERENCES "public"."clients"("id") ON DELETE cascade ON UPDATE no action;
ALTER TABLE "review_requests" DROP CONSTRAINT IF EXISTS "review_requests_workspace_id_workspaces_id_fk";
ALTER TABLE "review_requests" ADD CONSTRAINT "review_requests_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;
ALTER TABLE "customer_reviews" DROP CONSTRAINT IF EXISTS "customer_reviews_workspace_id_workspaces_id_fk";
ALTER TABLE "customer_reviews" ADD CONSTRAINT "customer_reviews_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;
ALTER TABLE "customer_reviews" DROP CONSTRAINT IF EXISTS "customer_reviews_client_id_clients_id_fk";
ALTER TABLE "customer_reviews" ADD CONSTRAINT "customer_reviews_client_id_clients_id_fk" FOREIGN KEY ("client_id") REFERENCES "public"."clients"("id") ON DELETE cascade ON UPDATE no action;

CREATE INDEX IF NOT EXISTS "review_requests_workspace" ON "review_requests" USING btree ("workspace_id");
CREATE INDEX IF NOT EXISTS "customer_reviews_workspace" ON "customer_reviews" USING btree ("workspace_id","reviewed_on");
