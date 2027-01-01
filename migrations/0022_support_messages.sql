-- Messages between a customer and the owner of the platform. One conversation per person.
CREATE TABLE IF NOT EXISTS "support_messages" (
  "id" serial PRIMARY KEY NOT NULL,
  "uid" text NOT NULL CONSTRAINT "support_messages_uid_users_uid_fk" REFERENCES "users"("uid") ON DELETE cascade,
  "workspace_id" text CONSTRAINT "support_messages_workspace_id_workspaces_id_fk" REFERENCES "workspaces"("id") ON DELETE set null,
  "from_owner" boolean DEFAULT false NOT NULL,
  "body" text NOT NULL,
  "done_at" timestamp,
  "created_at" timestamp DEFAULT now() NOT NULL
);
CREATE INDEX IF NOT EXISTS "support_messages_uid_idx" ON "support_messages" ("uid", "id");
CREATE INDEX IF NOT EXISTS "support_messages_workspace_idx" ON "support_messages" ("workspace_id");
