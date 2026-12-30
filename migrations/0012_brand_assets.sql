-- Pictures: the library, the logo and second color of a brand, and one picture per post.
CREATE TABLE IF NOT EXISTS "brand_assets" (
	"id" text PRIMARY KEY NOT NULL,
	"workspace_id" text NOT NULL,
	"name" text NOT NULL,
	"alt" text DEFAULT '' NOT NULL,
	"type" text NOT NULL,
	"width" integer NOT NULL,
	"height" integer NOT NULL,
	"bytes" integer NOT NULL,
	"hash" text NOT NULL,
	"data" bytea,
	"small_type" text NOT NULL,
	"small" bytea,
	"design" jsonb,
	"deleted_at" timestamp,
	"created_at" timestamp DEFAULT now() NOT NULL
);
ALTER TABLE "customer_brand_kits" ADD COLUMN IF NOT EXISTS "secondary_color" text DEFAULT '#0f172a' NOT NULL;
ALTER TABLE "customer_brand_kits" ADD COLUMN IF NOT EXISTS "logo_id" text;
ALTER TABLE "posts" ADD COLUMN IF NOT EXISTS "image_id" text;

ALTER TABLE "brand_assets" DROP CONSTRAINT IF EXISTS "brand_assets_workspace_id_workspaces_id_fk";
ALTER TABLE "brand_assets" ADD CONSTRAINT "brand_assets_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;
ALTER TABLE "customer_brand_kits" DROP CONSTRAINT IF EXISTS "customer_brand_kits_logo_id_brand_assets_id_fk";
ALTER TABLE "customer_brand_kits" ADD CONSTRAINT "customer_brand_kits_logo_id_brand_assets_id_fk" FOREIGN KEY ("logo_id") REFERENCES "public"."brand_assets"("id") ON DELETE no action ON UPDATE no action;
ALTER TABLE "posts" DROP CONSTRAINT IF EXISTS "posts_image_id_brand_assets_id_fk";
ALTER TABLE "posts" ADD CONSTRAINT "posts_image_id_brand_assets_id_fk" FOREIGN KEY ("image_id") REFERENCES "public"."brand_assets"("id") ON DELETE no action ON UPDATE no action;

CREATE INDEX IF NOT EXISTS "brand_assets_workspace" ON "brand_assets" USING btree ("workspace_id","created_at");
