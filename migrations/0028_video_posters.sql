-- A small still of each video, for lists.
ALTER TABLE "media_jobs" ADD COLUMN IF NOT EXISTS "poster" text;
