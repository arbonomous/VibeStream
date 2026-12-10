ALTER TABLE streams ADD COLUMN IF NOT EXISTS publisher_session uuid;
ALTER TABLE streams ADD COLUMN IF NOT EXISTS last_capture_at timestamptz;
