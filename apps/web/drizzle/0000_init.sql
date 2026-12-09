CREATE TABLE IF NOT EXISTS users (
  id text PRIMARY KEY,
  handle text NOT NULL UNIQUE,
  display_name text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS streams (
  id text PRIMARY KEY,
  user_id text NOT NULL REFERENCES users(id),
  slug text NOT NULL UNIQUE,
  title text NOT NULL,
  live boolean NOT NULL DEFAULT false,
  stack jsonb NOT NULL DEFAULT '[]',
  livekit_room text NOT NULL,
  started_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS vod_chapters (
  id text PRIMARY KEY,
  stream_id text NOT NULL REFERENCES streams(id),
  kind text NOT NULL CHECK (kind IN ('prompt_submitted', 'build_succeeded')),
  label text NOT NULL,
  offset_seconds integer NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS vod_chapters_stream_idx ON vod_chapters(stream_id);
