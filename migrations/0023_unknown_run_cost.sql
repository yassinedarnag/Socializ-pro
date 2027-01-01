-- The cost of an AI run can be unknown (a model without a listed price, or a failed call).
ALTER TABLE "task_executions" ALTER COLUMN "estimated_cost_usd" DROP NOT NULL;
ALTER TABLE "task_executions" ALTER COLUMN "estimated_cost_usd" DROP DEFAULT;
