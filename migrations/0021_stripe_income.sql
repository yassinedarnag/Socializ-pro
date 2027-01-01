-- What Stripe really charges per month, and if it is real money. Both stay empty until Stripe reports the next time.
ALTER TABLE "workspace_subscriptions" ADD COLUMN IF NOT EXISTS "stripe_monthly_usd" double precision;
ALTER TABLE "workspace_subscriptions" ADD COLUMN IF NOT EXISTS "stripe_live" boolean;
