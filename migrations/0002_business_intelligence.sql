-- Business intelligence layer: goals, sales, activity events, actions and reviews.
CREATE TABLE "activity_events" (
	"id" text PRIMARY KEY NOT NULL,
	"workspace_id" text NOT NULL,
	"type" text NOT NULL,
	"entity_type" text NOT NULL,
	"entity_id" text NOT NULL,
	"properties" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"occurred_at" timestamp DEFAULT now() NOT NULL
);

CREATE TABLE "business_actions" (
	"id" text PRIMARY KEY NOT NULL,
	"workspace_id" text NOT NULL,
	"source_module" text NOT NULL,
	"finding_key" text NOT NULL,
	"goal_metric" text NOT NULL,
	"period_ym" text NOT NULL,
	"title" text NOT NULL,
	"detail" text DEFAULT '' NOT NULL,
	"status" text DEFAULT 'open' NOT NULL,
	"completed_at" timestamp,
	"created_at" timestamp DEFAULT now() NOT NULL
);

CREATE TABLE "business_goals" (
	"id" text PRIMARY KEY NOT NULL,
	"workspace_id" text NOT NULL,
	"metric" text NOT NULL,
	"period_ym" text NOT NULL,
	"target_value" double precision NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);

CREATE TABLE "business_reviews" (
	"id" text PRIMARY KEY NOT NULL,
	"workspace_id" text NOT NULL,
	"period_ym" text NOT NULL,
	"is_final" boolean DEFAULT false NOT NULL,
	"snapshot" jsonb NOT NULL,
	"summary" text NOT NULL,
	"summary_source" text NOT NULL,
	"generated_at" timestamp DEFAULT now() NOT NULL
);

CREATE TABLE "business_transactions" (
	"id" text PRIMARY KEY NOT NULL,
	"workspace_id" text NOT NULL,
	"client_id" text,
	"kind" text DEFAULT 'sale' NOT NULL,
	"amount_usd" double precision NOT NULL,
	"occurred_on" text NOT NULL,
	"description" text DEFAULT '' NOT NULL,
	"source" text DEFAULT 'manual' NOT NULL,
	"source_ref" text,
	"voided_at" timestamp,
	"created_at" timestamp DEFAULT now() NOT NULL
);

ALTER TABLE "activity_events" ADD CONSTRAINT "activity_events_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;

ALTER TABLE "business_actions" ADD CONSTRAINT "business_actions_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;

ALTER TABLE "business_goals" ADD CONSTRAINT "business_goals_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;

ALTER TABLE "business_reviews" ADD CONSTRAINT "business_reviews_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;

ALTER TABLE "business_transactions" ADD CONSTRAINT "business_transactions_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;

ALTER TABLE "business_transactions" ADD CONSTRAINT "business_transactions_client_id_clients_id_fk" FOREIGN KEY ("client_id") REFERENCES "public"."clients"("id") ON DELETE set null ON UPDATE no action;

CREATE INDEX "activity_events_lookup" ON "activity_events" USING btree ("workspace_id","type","occurred_at");

CREATE UNIQUE INDEX "business_actions_unique" ON "business_actions" USING btree ("workspace_id","period_ym","finding_key");

CREATE UNIQUE INDEX "business_goals_unique" ON "business_goals" USING btree ("workspace_id","metric","period_ym");

CREATE UNIQUE INDEX "business_reviews_unique" ON "business_reviews" USING btree ("workspace_id","period_ym");

CREATE INDEX "business_transactions_period" ON "business_transactions" USING btree ("workspace_id","occurred_on");

CREATE UNIQUE INDEX "business_transactions_source" ON "business_transactions" USING btree ("workspace_id","source","source_ref") WHERE voided_at IS NULL;
