-- Loyalty: points program, points ledger, and private card links.
CREATE TABLE IF NOT EXISTS "loyalty_programs" (
	"workspace_id" text PRIMARY KEY NOT NULL,
	"enabled" boolean DEFAULT true NOT NULL,
	"points_per_usd" double precision NOT NULL,
	"started_on" text NOT NULL,
	"rewards" jsonb NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
CREATE TABLE IF NOT EXISTS "loyalty_entries" (
	"id" text PRIMARY KEY NOT NULL,
	"workspace_id" text NOT NULL,
	"client_id" text NOT NULL,
	"kind" text NOT NULL,
	"points" bigint NOT NULL,
	"transaction_id" text,
	"label" text DEFAULT '' NOT NULL,
	"cost_usd" double precision,
	"request_id" text,
	"created_at" timestamp DEFAULT now() NOT NULL
);
CREATE TABLE IF NOT EXISTS "loyalty_cards" (
	"client_id" text PRIMARY KEY NOT NULL,
	"workspace_id" text NOT NULL,
	"token" text NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "loyalty_cards_token_unique" UNIQUE("token")
);

ALTER TABLE "loyalty_programs" DROP CONSTRAINT IF EXISTS "loyalty_programs_workspace_id_workspaces_id_fk";
ALTER TABLE "loyalty_programs" ADD CONSTRAINT "loyalty_programs_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;
ALTER TABLE "loyalty_entries" DROP CONSTRAINT IF EXISTS "loyalty_entries_workspace_id_workspaces_id_fk";
ALTER TABLE "loyalty_entries" ADD CONSTRAINT "loyalty_entries_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;
ALTER TABLE "loyalty_entries" DROP CONSTRAINT IF EXISTS "loyalty_entries_client_id_clients_id_fk";
ALTER TABLE "loyalty_entries" ADD CONSTRAINT "loyalty_entries_client_id_clients_id_fk" FOREIGN KEY ("client_id") REFERENCES "public"."clients"("id") ON DELETE cascade ON UPDATE no action;
ALTER TABLE "loyalty_entries" DROP CONSTRAINT IF EXISTS "loyalty_entries_transaction_id_business_transactions_id_fk";
ALTER TABLE "loyalty_entries" ADD CONSTRAINT "loyalty_entries_transaction_id_business_transactions_id_fk" FOREIGN KEY ("transaction_id") REFERENCES "public"."business_transactions"("id") ON DELETE cascade ON UPDATE no action;
ALTER TABLE "loyalty_cards" DROP CONSTRAINT IF EXISTS "loyalty_cards_client_id_clients_id_fk";
ALTER TABLE "loyalty_cards" ADD CONSTRAINT "loyalty_cards_client_id_clients_id_fk" FOREIGN KEY ("client_id") REFERENCES "public"."clients"("id") ON DELETE cascade ON UPDATE no action;
ALTER TABLE "loyalty_cards" DROP CONSTRAINT IF EXISTS "loyalty_cards_workspace_id_workspaces_id_fk";
ALTER TABLE "loyalty_cards" ADD CONSTRAINT "loyalty_cards_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;

CREATE INDEX IF NOT EXISTS "loyalty_entries_client" ON "loyalty_entries" USING btree ("workspace_id","client_id");
CREATE UNIQUE INDEX IF NOT EXISTS "loyalty_entries_transaction" ON "loyalty_entries" USING btree ("transaction_id","kind");
CREATE UNIQUE INDEX IF NOT EXISTS "loyalty_entries_request" ON "loyalty_entries" USING btree ("workspace_id","request_id");
