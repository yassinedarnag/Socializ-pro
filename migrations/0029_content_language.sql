-- The language AI writes in for a customer.
ALTER TABLE "customer_brand_kits" ADD COLUMN IF NOT EXISTS "content_language" text DEFAULT 'en' NOT NULL;
