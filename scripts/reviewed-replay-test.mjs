// Run against local web/realtime on an isolated fixture database and asset directory.
import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { spawn } from "node:child_process";
import { once } from "node:events";
import {
  mkdir,
  unlink,
  writeFile,
  copyFile,
  appendFile,
  rm,
} from "node:fs/promises";
import { isAbsolute, join } from "node:path";
import pg from "pg";
import { digest } from "@vibestream/rooms";

const {
  DATABASE_URL,
  VS_ASSET_DIRECTORY,
  VS_TEST_REPLAY_MP4,
  VS_TEST_SNAPSHOT_ZIP,
} = process.env;
if (
  process.env.VS_SYNTHETIC_TEST_DB !== "1" ||
  !DATABASE_URL ||
  !VS_ASSET_DIRECTORY ||
  !isAbsolute(VS_ASSET_DIRECTORY) ||
  !VS_TEST_REPLAY_MP4 ||
  !VS_TEST_SNAPSHOT_ZIP
)
  throw new Error(
    "Use a disposable fixture database/asset directory and only synthetic media",
  );
const base = process.env.VS_TEST_WEB_ORIGIN || "http://localhost:3000";
const id = randomUUID().slice(0, 8);
const room = `private-fixture-${id}`;
const open = `open-fixture-${id}`;
const code = randomBytes(24).toString("base64url");
const dir = join(VS_ASSET_DIRECTORY, room);
const replay = join(dir, "replay.mp4");
const client = new pg.Client({ connectionString: DATABASE_URL });
const query = (kind) =>
  fetch(`${base}/api/room-assets`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ room, code, kind }),
  });
async function run(args) {
  const child = spawn(process.execPath, args, {
    env: { ...process.env, VS_TEST_ROOM: room, VS_TEST_ROOM_CODE: code },
    stdio: "inherit",
  });
  assert.equal((await once(child, "exit"))[0], 0);
}
await client.connect();
try {
  await client.query(
    "INSERT INTO users (id,handle,display_name) VALUES ($1,$1,'Synthetic profile')",
    [id],
  );
  await client.query(
    "INSERT INTO room_access (slug,code_hash) VALUES ($1,$2),($3,NULL)",
    [room, digest(code), open],
  );
  await client.query(
    "INSERT INTO streams(id,user_id,slug,title,livekit_room) VALUES ($1,$3,$1,'Private synthetic metadata',$1),($2,$3,$2,'Open synthetic metadata',$2)",
    [room, open, id],
  );
  const directory = await (await fetch(`${base}/api/streams`)).json();
  assert.ok(!directory.streams.some((entry) => entry.slug === room));
  assert.equal(
    directory.streams.find((entry) => entry.slug === open)?.streamer,
    "Synthetic profile",
  );
  await mkdir(dir, { recursive: true, mode: 0o700 });
  await copyFile(VS_TEST_REPLAY_MP4, replay);
  await copyFile(VS_TEST_SNAPSHOT_ZIP, join(dir, "snapshot.zip"));
  const chapters = join(dir, "chapters.json");
  await writeFile(
    chapters,
    JSON.stringify([
      {
        kind: "build_succeeded",
        label: "Fixture build chapter",
        offsetSeconds: 2,
      },
    ]),
  );
  assert.equal((await query("replay")).status, 404);
  await run(["scripts/replay-register.mjs", "--reviewed", room]);
  await unlink(chapters);
  await run(["scripts/room-archive-test.cjs"]);
  const ticket = (await (await query("replay")).json()).url;
  await appendFile(replay, Buffer.from([1, 2, 3]));
  assert.equal((await query("replay")).status, 404);
  assert.equal((await fetch(base + ticket)).status, 404);
  console.log(
    "PASS: directory privacy, Postgres chapters survive removal of the authoring manifest, and replaced media is denied",
  );
} finally {
  await client.query("DELETE FROM streams WHERE id IN ($1,$2)", [room, open]);
  await client.query("DELETE FROM room_access WHERE slug IN ($1,$2)", [
    room,
    open,
  ]);
  await client.query("DELETE FROM users WHERE id=$1", [id]);
  await client.end();
  await rm(dir, { recursive: true, force: true });
}
