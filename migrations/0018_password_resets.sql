-- Links from "Forgot password" emails. Only a fingerprint of the key is kept, so a copy of this table opens no account.
CREATE TABLE IF NOT EXISTS "password_resets" (
  "token_hash" text PRIMARY KEY NOT NULL,
  "uid" text NOT NULL,
  "expires_at" timestamp NOT NULL,
  "created_at" timestamp DEFAULT now() NOT NULL
);
ALTER TABLE "password_resets" DROP CONSTRAINT IF EXISTS "password_resets_uid_users_uid_fk";
ALTER TABLE "password_resets" ADD CONSTRAINT "password_resets_uid_users_uid_fk" FOREIGN KEY ("uid") REFERENCES "public"."users"("uid") ON DELETE cascade ON UPDATE no action;
CREATE INDEX IF NOT EXISTS "password_resets_uid_idx" ON "password_resets" ("uid");
