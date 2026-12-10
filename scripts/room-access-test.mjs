import assert from "node:assert/strict";
import { once } from "node:events";
import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
import pg from "pg";
import WebSocket from "ws";
import { digest } from "@vibestream/rooms";

const connectionString = process.env.DATABASE_URL;
if (!connectionString || process.env.VS_SYNTHETIC_TEST_DB !== "1")
  throw new Error("Use a dedicated disposable synthetic test database");
const sql = new pg.Client({ connectionString });
const slug = `private-fixture-${process.pid}`;
const code = randomBytes(24).toString("base64url");
let server;
const sockets = [];
const start = async () => {
  server = spawn(process.execPath, ["apps/realtime/dist/server.js"], {
    env: { ...process.env, PORT: "0", REALTIME_HOST: "127.0.0.1" },
    stdio: ["ignore", "pipe", "inherit"],
  });
  const [log] = await once(server.stdout, "data");
  return `ws://127.0.0.1:${String(log).trim().split(":").at(-1)}`;
};
function viewer(base, given, channel = "authorize") {
  const connection = new WebSocket(`${base}/stream/${slug}`);
  sockets.push(connection);
  const snapshots = [];
  connection.on("message", (raw) => snapshots.push(JSON.parse(raw)));
  connection.on("open", () =>
    connection.send(JSON.stringify({ channel, code: given })),
  );
  return { connection, snapshots };
}
async function waitFor(get) {
  for (let i = 0; i < 200; i++) {
    const found = get();
    if (found) return found;
    await delay(20);
  }
  throw new Error("Timed out waiting for saved chat");
}
try {
  await sql.connect();
  await sql.query("INSERT INTO room_access (slug,code_hash) VALUES ($1,$2)", [
    slug,
    digest(code),
  ]);
  let base = await start();
  for (const [given, channel] of [
    ["no", "authorize"],
    [code, "chat"],
  ]) {
    const denied = viewer(base, given, channel);
    assert.equal((await once(denied.connection, "close"))[0], 4401);
    assert.deepEqual(denied.snapshots, []);
  }
  const browser = viewer(base, code);
  await waitFor(() => browser.snapshots[0]?.channel === "snapshot");
  const fake = "sk-" + "exampleFixture".repeat(4);
  browser.connection.send(
    JSON.stringify({ channel: "chat", text: `hello ${fake}` }),
  );
  const message = await waitFor(() => browser.snapshots.at(-1)?.chat?.[0]);
  assert.equal(message.text, "hello [REDACTED]");
  assert.equal(
    (await sql.query("SELECT message FROM room_chat WHERE slug=$1", [slug]))
      .rows[0].message,
    "hello [REDACTED]",
  );
  const done = once(server, "exit");
  server.kill();
  await done;
  base = await start();
  const after = viewer(base, code);
  assert.equal(
    (await waitFor(() => after.snapshots[0]?.chat?.[0])).text,
    "hello [REDACTED]",
  );
  const denied = viewer(base, "");
  assert.equal((await once(denied.connection, "close"))[0], 4401);
  assert.deepEqual(denied.snapshots, []);
  console.log(
    "PASS: private room rejects wrong/missing codes before sending history; only scrubbed chat survives PostgreSQL-backed hub restart",
  );
} finally {
  for (const socket of sockets) socket.terminate();
  server?.kill();
  await sql
    .query("DELETE FROM room_access WHERE slug=$1", [slug])
    .catch(() => {});
  await sql.end();
}
