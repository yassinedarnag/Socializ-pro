-- A video in a post. The approval covers this exact video.
ALTER TABLE "posts" ADD COLUMN IF NOT EXISTS "video_id" text;
DO $$ BEGIN
  ALTER TABLE "posts" ADD CONSTRAINT "posts_video_id_media_assets_id_fk" FOREIGN KEY ("video_id") REFERENCES "media_assets"("id");
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
