-- The guided start on the home page: closed for good once the customer finishes or skips it.
ALTER TABLE "customer_brand_kits" ADD COLUMN IF NOT EXISTS "guide_closed_at" timestamp;
-- Customers who already work with the app do not need it. They can open it from the setup list.
UPDATE "customer_brand_kits" k SET "guide_closed_at" = now() AT TIME ZONE 'UTC'
WHERE "guide_closed_at" IS NULL AND ("onboarding_completed" OR EXISTS (SELECT 1 FROM "posts" p WHERE p."workspace_id" = k."workspace_id"));
