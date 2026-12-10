import { createHash, timingSafeEqual } from "node:crypto";
import pg from "pg";

export type Chat = { id: string; user: string; text: string; at: string };
export const slugPattern = /^[a-z0-9][a-z0-9-]{0,63}$/;
export const digest = (code: string) =>
  createHash("sha256").update(code, "utf8").digest();
const zero = Buffer.alloc(32);
const validCode = /^[A-Za-z0-9_-]{32,64}$/;
let pool: pg.Pool | undefined;
function db() {
  if (!process.env.DATABASE_URL) return null;
  return (pool ??= new pg.Pool({
    connectionString: process.env.DATABASE_URL,
    max: 8,
    connectionTimeoutMillis: 3000,
    statement_timeout: 3000,
    idleTimeoutMillis: 10000,
  }));
}

/** No configured database means loopback demo only, and must be opted into by both services. */
export async function canJoin(
  slug: string,
  code: unknown,
  local: boolean,
  publisher = false,
  requirePrivate = false,
): Promise<boolean> {
  if (!slugPattern.test(slug)) return false;
  const pool = db();
  if (!pool) return local;
  const { rows } = await pool.query<{ code_hash: Buffer | null }>(
    "SELECT code_hash FROM room_access WHERE slug = $1",
    [slug],
  );
  const room = rows[0];
  if (!room) return false;
  if (room.code_hash === null) return !requirePrivate;
  if (publisher) return !requirePrivate;
  const wellFormed = typeof code === "string" && validCode.test(code);
  return (
    timingSafeEqual(wellFormed ? digest(code) : zero, room.code_hash) &&
    wellFormed
  );
}

export async function chatHistory(slug: string): Promise<Chat[]> {
  const pool = db();
  if (!pool) return [];
  const { rows } = await pool.query<{
    id: string;
    viewer_name: string;
    message: string;
    sent_at: Date;
  }>(
    "SELECT id, viewer_name, message, sent_at FROM (SELECT * FROM room_chat WHERE slug = $1 ORDER BY seq DESC LIMIT 75) c ORDER BY seq ASC",
    [slug],
  );
  return rows.map((row) => ({
    id: row.id,
    user: row.viewer_name,
    text: row.message,
    at: row.sent_at.toISOString(),
  }));
}

export async function storeChat(slug: string, chat: Chat) {
  const pool = db();
  if (!pool) return;
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query(
      "SELECT slug FROM room_access WHERE slug = $1 FOR UPDATE",
      [slug],
    );
    await client.query(
      "INSERT INTO room_chat (slug, id, viewer_name, message, sent_at) VALUES ($1, $2, $3, $4, $5)",
      [slug, chat.id, chat.user, chat.text, chat.at],
    );
    await client.query(
      "DELETE FROM room_chat WHERE slug = $1 AND seq < (SELECT seq FROM room_chat WHERE slug = $1 ORDER BY seq DESC OFFSET 999 LIMIT 1)",
      [slug],
    );
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {});
    throw error;
  } finally {
    client.release();
  }
}

export type ReplayChapter = {
  kind: "prompt_submitted" | "build_succeeded";
  label: string;
  offsetSeconds: number;
};
export async function reviewedReplay(slug: string, hash: string) {
  const pool = db();
  if (!pool) return null;
  const { rows } = await pool.query<{ chapters: ReplayChapter[] }>(
    "SELECT r.chapters FROM room_replays r JOIN room_access a USING (slug) WHERE r.slug=$1 AND r.sha256=$2 AND a.code_hash IS NOT NULL",
    [slug, hash],
  );
  return rows[0]?.chapters ?? null;
}

export async function touchStream(
  slug: string,
  session: string,
  started: number,
) {
  const pool = db();
  if (!pool) return;
  await pool.query(
    `UPDATE streams s SET publisher_session=$2, live=true,
    started_at=CASE WHEN publisher_session=$2 THEN started_at ELSE $3 END, last_capture_at=clock_timestamp()
    WHERE s.slug=$1 AND EXISTS (SELECT 1 FROM room_access a WHERE a.slug=s.slug)`,
    [slug, session, new Date(started)],
  );
}
export async function finishStream(slug: string, session: string) {
  const pool = db();
  if (!pool) return;
  await pool.query(
    `UPDATE streams SET publisher_session=NULL,live=false WHERE slug=$1 AND publisher_session=$2`,
    [slug, session],
  );
}
