-- AI pictures and videos for customers, and what several servers need to know of each other.
ALTER TABLE "brand_assets" ADD COLUMN IF NOT EXISTS "ai_model" text;
CREATE TABLE IF NOT EXISTS "media_jobs" (
	"id" text PRIMARY KEY NOT NULL,
	"workspace_id" text NOT NULL,
	"kind" text NOT NULL,
	"prompt" text NOT NULL,
	"style" text NOT NULL,
	"shape" text NOT NULL,
	"seconds" integer,
	"start_picture_id" text,
	"status" text DEFAULT 'queued' NOT NULL,
	"credits" integer NOT NULL,
	"attempts" integer DEFAULT 0 NOT NULL,
	"next_at" timestamp with time zone DEFAULT now() NOT NULL,
	"remote_id" text,
	"started_at" timestamp with time zone,
	"finished_at" timestamp with time zone,
	"result_id" text,
	"error" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
ALTER TABLE "media_jobs" DROP CONSTRAINT IF EXISTS "media_jobs_workspace_id_workspaces_id_fk";
ALTER TABLE "media_jobs" ADD CONSTRAINT "media_jobs_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;
CREATE INDEX IF NOT EXISTS "media_jobs_workspace" ON "media_jobs" USING btree ("workspace_id","created_at");
CREATE INDEX IF NOT EXISTS "media_jobs_next" ON "media_jobs" USING btree ("status","next_at");
CREATE TABLE IF NOT EXISTS "shared_leases" (
	"name" text PRIMARY KEY NOT NULL,
	"holder" text NOT NULL,
	"expires_at" timestamp with time zone NOT NULL
);
-- Not written to the log of the database: fast, and after a crash the counting simply starts again.
CREATE UNLOGGED TABLE IF NOT EXISTS "rate_counters" (
	"key" text NOT NULL,
	"period" bigint NOT NULL,
	"hits" integer NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	CONSTRAINT "rate_counters_key_period_pk" PRIMARY KEY("key","period")
);
CREATE INDEX IF NOT EXISTS "rate_counters_expires" ON "rate_counters" USING btree ("expires_at");
