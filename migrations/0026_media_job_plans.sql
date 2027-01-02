-- Videos made from the customer's own pictures: the scenes.
ALTER TABLE "media_jobs" ADD COLUMN IF NOT EXISTS "plan" jsonb;
