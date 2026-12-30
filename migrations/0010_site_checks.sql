-- SEO: what was found on a customer's own website.
CREATE TABLE IF NOT EXISTS "site_checks" (
	"id" text PRIMARY KEY NOT NULL,
	"workspace_id" text NOT NULL,
	"url" text NOT NULL,
	"result" jsonb NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL
);

ALTER TABLE "site_checks" DROP CONSTRAINT IF EXISTS "site_checks_workspace_id_workspaces_id_fk";
ALTER TABLE "site_checks" ADD CONSTRAINT "site_checks_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;

CREATE INDEX IF NOT EXISTS "site_checks_workspace" ON "site_checks" USING btree ("workspace_id","created_at");
