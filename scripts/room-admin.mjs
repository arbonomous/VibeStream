// Server operator only. Generates a fresh high-entropy code instead of accepting a memorable password.
import { randomBytes } from "node:crypto";
import pg from "pg";
import { digest, slugPattern } from "@vibestream/rooms";
const [operation, slug, argument] = process.argv.slice(2);
if (
  !process.env.DATABASE_URL ||
  !slugPattern.test(slug ?? "") ||
  argument ||
  !["private", "open", "clear-chat"].includes(operation)
) {
  console.error(
    "Usage: DATABASE_URL=... npm run room:admin -- <private|open|clear-chat> <room-slug>",
  );
  process.exit(2);
}
const client = new pg.Client({ connectionString: process.env.DATABASE_URL });
try {
  await client.connect();
  if (operation === "clear-chat") {
    const result = await client.query("DELETE FROM room_chat WHERE slug=$1", [
      slug,
    ]);
    console.log(`Cleared ${result.rowCount} stored chat messages.`);
  } else {
    const code =
      operation === "private" ? randomBytes(24).toString("base64url") : null;
    await client.query(
      "INSERT INTO room_access (slug,code_hash) VALUES ($1,$2) ON CONFLICT (slug) DO UPDATE SET code_hash=excluded.code_hash",
      [slug, code ? digest(code) : null],
    );
    if (code) console.log(code);
    else
      console.log(
        `Room ${slug} is open to any viewer who can reach the server.`,
      );
  }
} finally {
  await client.end();
}
