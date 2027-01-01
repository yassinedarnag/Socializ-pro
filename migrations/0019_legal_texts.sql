-- The owner's terms and privacy policy. Each change is a new row, so it stays clear which text applied when.
-- The newest row of a kind is the one that counts; an empty text means the page is offline.
CREATE TABLE IF NOT EXISTS "legal_texts" (
  "id" serial PRIMARY KEY NOT NULL,
  "kind" text NOT NULL,
  "text" text NOT NULL,
  "published_by" text NOT NULL,
  "created_at" timestamp DEFAULT now() NOT NULL
);
CREATE INDEX IF NOT EXISTS "legal_texts_kind_idx" ON "legal_texts" ("kind", "id");
