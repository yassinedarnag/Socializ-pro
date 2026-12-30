-- Online shop: order files, orders with their products, and a mark on people who came from an order.
ALTER TABLE "clients" ADD COLUMN IF NOT EXISTS "from_shop" boolean DEFAULT false NOT NULL;
CREATE TABLE IF NOT EXISTS "shop_imports" (
	"id" text PRIMARY KEY NOT NULL,
	"workspace_id" text NOT NULL,
	"shop" text NOT NULL,
	"file_name" text DEFAULT '' NOT NULL,
	"orders_added" integer DEFAULT 0 NOT NULL,
	"orders_known" integer DEFAULT 0 NOT NULL,
	"sales_linked" integer DEFAULT 0 NOT NULL,
	"refunds_added" integer DEFAULT 0 NOT NULL,
	"people" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"undone_at" timestamp
);
CREATE TABLE IF NOT EXISTS "shop_orders" (
	"id" text PRIMARY KEY NOT NULL,
	"workspace_id" text NOT NULL,
	"import_id" text NOT NULL,
	"shop" text NOT NULL,
	"number" text NOT NULL,
	"ordered_on" text NOT NULL,
	"total_usd" double precision NOT NULL,
	"refunded_usd" double precision DEFAULT 0 NOT NULL,
	"items" jsonb NOT NULL,
	"client_id" text,
	"transaction_id" text NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL
);

ALTER TABLE "shop_imports" DROP CONSTRAINT IF EXISTS "shop_imports_workspace_id_workspaces_id_fk";
ALTER TABLE "shop_imports" ADD CONSTRAINT "shop_imports_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;
ALTER TABLE "shop_orders" DROP CONSTRAINT IF EXISTS "shop_orders_workspace_id_workspaces_id_fk";
ALTER TABLE "shop_orders" ADD CONSTRAINT "shop_orders_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;
ALTER TABLE "shop_orders" DROP CONSTRAINT IF EXISTS "shop_orders_import_id_shop_imports_id_fk";
ALTER TABLE "shop_orders" ADD CONSTRAINT "shop_orders_import_id_shop_imports_id_fk" FOREIGN KEY ("import_id") REFERENCES "public"."shop_imports"("id") ON DELETE cascade ON UPDATE no action;
ALTER TABLE "shop_orders" DROP CONSTRAINT IF EXISTS "shop_orders_client_id_clients_id_fk";
ALTER TABLE "shop_orders" ADD CONSTRAINT "shop_orders_client_id_clients_id_fk" FOREIGN KEY ("client_id") REFERENCES "public"."clients"("id") ON DELETE set null ON UPDATE no action;
ALTER TABLE "shop_orders" DROP CONSTRAINT IF EXISTS "shop_orders_transaction_id_business_transactions_id_fk";
ALTER TABLE "shop_orders" ADD CONSTRAINT "shop_orders_transaction_id_business_transactions_id_fk" FOREIGN KEY ("transaction_id") REFERENCES "public"."business_transactions"("id") ON DELETE cascade ON UPDATE no action;

CREATE INDEX IF NOT EXISTS "shop_imports_workspace" ON "shop_imports" USING btree ("workspace_id","created_at");
CREATE UNIQUE INDEX IF NOT EXISTS "shop_orders_number" ON "shop_orders" USING btree ("workspace_id","shop","number");
CREATE INDEX IF NOT EXISTS "shop_orders_day" ON "shop_orders" USING btree ("workspace_id","ordered_on");
CREATE INDEX IF NOT EXISTS "shop_orders_import" ON "shop_orders" USING btree ("import_id");
CREATE INDEX IF NOT EXISTS "shop_orders_client" ON "shop_orders" USING btree ("client_id");
CREATE INDEX IF NOT EXISTS "shop_orders_transaction" ON "shop_orders" USING btree ("transaction_id");
