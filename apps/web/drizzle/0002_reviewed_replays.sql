CREATE TABLE IF NOT EXISTS room_replays (
  slug text PRIMARY KEY REFERENCES room_access(slug) ON DELETE CASCADE,
  sha256 text NOT NULL CHECK (sha256 ~ '^[a-f0-9]{64}$'),
  chapters jsonb NOT NULL CHECK (jsonb_typeof(chapters) = 'array' AND jsonb_array_length(chapters) <= 50),
  reviewed_at timestamptz NOT NULL DEFAULT now()
);
