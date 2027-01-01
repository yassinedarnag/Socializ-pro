-- Pictures, sound and video that were made here are kept, so they can be opened again later.
ALTER TABLE "media_assets" ADD COLUMN IF NOT EXISTS "file_bytes" integer;
CREATE TABLE IF NOT EXISTS "media_files" (
	"asset_id" text PRIMARY KEY NOT NULL,
	"data" bytea NOT NULL
);
ALTER TABLE "media_files" DROP CONSTRAINT IF EXISTS "media_files_asset_id_media_assets_id_fk";
ALTER TABLE "media_files" ADD CONSTRAINT "media_files_asset_id_media_assets_id_fk" FOREIGN KEY ("asset_id") REFERENCES "public"."media_assets"("id") ON DELETE cascade ON UPDATE no action;
