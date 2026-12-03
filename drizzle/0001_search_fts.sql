ALTER TABLE "search_documents"
  ADD COLUMN IF NOT EXISTS "search_vector" tsvector GENERATED ALWAYS AS (
    setweight(to_tsvector('simple', coalesce("title", '')), 'A') ||
    setweight(to_tsvector('simple', coalesce("brand", '')), 'B') ||
    setweight(to_tsvector('simple', coalesce("sku", '')), 'B')
  ) STORED;

CREATE INDEX IF NOT EXISTS "search_documents_fts_idx"
  ON "search_documents" USING gin("search_vector");
