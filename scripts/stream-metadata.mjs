// Admin-only configuration for already registered room + local stream profile.
import { slugPattern } from "@vibestream/rooms";
import { scrubText } from "@vibestream/redaction-core";
import pg from "pg";
const [slug, handle, rawDisplay, rawTitle, extra] = process.argv.slice(2);
const clean = (value, max) =>
  scrubText(value ?? "")
    .text.trim()
    .slice(0, max);
const display = clean(rawDisplay, 60),
  title = clean(rawTitle, 100);
if (
  !process.env.DATABASE_URL ||
  !slugPattern.test(slug ?? "") ||
  !slugPattern.test(handle ?? "") ||
  !display ||
  !title ||
  extra
) {
  console.error(
    'Usage: npm run stream:metadata -- ROOM PROFILE_HANDLE "DISPLAY NAME" "STREAM TITLE"',
  );
  process.exit(2);
}
const db = new pg.Client({ connectionString: process.env.DATABASE_URL });
try {
  await db.connect();
  await db.query("BEGIN");
  const found = await db.query(
    "SELECT code_hash FROM room_access WHERE slug=$1 FOR UPDATE",
    [slug],
  );
  if (found.rowCount !== 1) throw new Error("Register room access first");
  await db.query(
    "INSERT INTO users(id,handle,display_name) VALUES ($1,$2,$3) ON CONFLICT(id) DO UPDATE SET display_name=excluded.display_name",
    [`local:${handle}`, handle, display],
  );
  await db.query(
    "INSERT INTO streams(id,user_id,slug,title,livekit_room) VALUES ($1,$2,$3,$4,$3) ON CONFLICT(slug) DO UPDATE SET user_id=excluded.user_id,title=excluded.title",
    [`local:${slug}`, `local:${handle}`, slug, title],
  );
  await db.query("COMMIT");
  console.log(
    found.rows[0].code_hash
      ? "Saved private stream metadata."
      : "Saved metadata for a room already configured as open.",
  );
} catch (e) {
  await db.query("ROLLBACK").catch(() => {});
  throw e;
} finally {
  await db.end();
}
