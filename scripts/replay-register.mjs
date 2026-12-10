// Run only after human review of the entire MP4 and its chapter JSON. Does not upload files.
import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { lstat, readFile, realpath } from "node:fs/promises";
import { isAbsolute, join } from "node:path";
import pg from "pg";
import { slugPattern } from "@vibestream/rooms";
import { scrubText } from "@vibestream/redaction-core";
const [flag, slug, extra] = process.argv.slice(2);
const home = process.env.VS_ASSET_DIRECTORY;
if (
  flag !== "--reviewed" ||
  !slugPattern.test(slug ?? "") ||
  extra ||
  !home ||
  !isAbsolute(home) ||
  !process.env.DATABASE_URL
) {
  console.error(
    "After review, set DATABASE_URL and VS_ASSET_DIRECTORY and run npm run replay:register -- --reviewed ROOM",
  );
  process.exit(2);
}
const base = await realpath(home);
async function staged(name, max) {
  const path = join(base, slug, name);
  if ((await realpath(path)) !== path)
    throw new Error("Links are not accepted");
  const file = await lstat(path);
  if (!file.isFile() || file.nlink !== 1 || file.size < 1 || file.size > max)
    throw new Error("Invalid staged file");
  return path;
}
const video = await staged("replay.mp4", 1024 ** 3);
const manifest = JSON.parse(
  await readFile(await staged("chapters.json", 20000), "utf8"),
);
if (!Array.isArray(manifest) || manifest.length > 50)
  throw new Error("Invalid chapter list");
const chapters = manifest
  .map((value) => {
    if (
      !value ||
      typeof value.label !== "string" ||
      !Number.isSafeInteger(value.offsetSeconds) ||
      value.offsetSeconds < 0 ||
      value.offsetSeconds > 86400 ||
      !["prompt_submitted", "build_succeeded"].includes(value.kind)
    )
      throw new Error("Invalid chapter");
    return {
      kind: value.kind,
      label: scrubText(value.label).text.trim().slice(0, 90),
      offsetSeconds: value.offsetSeconds,
    };
  })
  .filter((c) => c.label)
  .sort((a, b) => a.offsetSeconds - b.offsetSeconds);
const hash = createHash("sha256");
for await (const block of createReadStream(video)) hash.update(block);
const db = new pg.Client({ connectionString: process.env.DATABASE_URL });
try {
  await db.connect();
  const result = await db.query(
    `INSERT INTO room_replays(slug,sha256,chapters)
    SELECT slug,$2,$3 FROM room_access WHERE slug=$1 AND code_hash IS NOT NULL
    ON CONFLICT (slug) DO UPDATE SET sha256=excluded.sha256, chapters=excluded.chapters, reviewed_at=now()`,
    [slug, hash.digest("hex"), JSON.stringify(chapters)],
  );
  if (result.rowCount !== 1)
    throw new Error("Replay needs a registered private room");
  console.log(
    `Registered ${chapters.length} reviewed chapters for this private replay.`,
  );
} finally {
  await db.end();
}
