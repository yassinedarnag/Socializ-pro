-- What stays after someone deletes their account: a fingerprint, no name or address.
-- It stops an old Google sign-in from opening the account again, and a late payment from starting a plan nobody can use.
CREATE TABLE IF NOT EXISTS "account_deletions" (
  "id" serial PRIMARY KEY NOT NULL,
  "uid_hash" text NOT NULL,
  "workspace_id" text,
  "deleted_at" timestamp DEFAULT now() NOT NULL
);
CREATE INDEX IF NOT EXISTS "account_deletions_uid_idx" ON "account_deletions" ("uid_hash");
CREATE INDEX IF NOT EXISTS "account_deletions_workspace_idx" ON "account_deletions" ("workspace_id");
