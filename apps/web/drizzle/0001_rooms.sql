-- Apply explicitly to databases initialized before this migration.
CREATE TABLE IF NOT EXISTS room_access (
  slug text PRIMARY KEY CHECK (slug ~ '^[a-z0-9][a-z0-9-]{0,63}$'),
  code_hash bytea CHECK (code_hash IS NULL OR octet_length(code_hash) = 32),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS room_chat (
  seq bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  slug text NOT NULL REFERENCES room_access(slug) ON DELETE CASCADE,
  id uuid NOT NULL UNIQUE,
  viewer_name text NOT NULL CHECK (length(viewer_name) BETWEEN 1 AND 40),
  message text NOT NULL CHECK (length(message) BETWEEN 1 AND 500),
  sent_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS room_chat_history ON room_chat(slug, seq DESC);
