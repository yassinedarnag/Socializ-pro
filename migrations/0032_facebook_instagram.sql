-- Facebook Pages and Instagram business accounts: publishing, comments and messages.
ALTER TABLE "social_connections" ADD COLUMN IF NOT EXISTS "page_id" text;
ALTER TABLE "social_connections" ADD COLUMN IF NOT EXISTS "user_ref" text;
ALTER TABLE "social_connections" ADD COLUMN IF NOT EXISTS "reads_messages" boolean DEFAULT false NOT NULL;
CREATE INDEX IF NOT EXISTS "social_connections_account" ON "social_connections" USING btree ("platform","external_id");
ALTER TABLE "inbox_messages" ADD COLUMN IF NOT EXISTS "network_kind" text;
ALTER TABLE "inbox_messages" ADD COLUMN IF NOT EXISTS "person_ref" text DEFAULT '' NOT NULL;
ALTER TABLE "inbox_messages" ADD COLUMN IF NOT EXISTS "post_ref" text DEFAULT '' NOT NULL;
