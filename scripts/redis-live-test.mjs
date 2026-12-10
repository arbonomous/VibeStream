import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { setTimeout as delay } from "node:timers/promises";
import { Redis } from "ioredis";
import WebSocket from "ws";
const { REDIS_URL, VS_SYNTHETIC_TEST_REDIS } = process.env;
if (VS_SYNTHETIC_TEST_REDIS !== "1" || !REDIS_URL)
  throw new Error("Use disposable synthetic Redis");
const namespace = `fixture-${randomBytes(6).toString("hex")}`;
const room = "synthetic-redis-test";
const prefix = `vibestream:${namespace}:`;
const inspect = new Redis(REDIS_URL);
const sockets = [];
let server;
async function start() {
  server = spawn(process.execPath, ["apps/realtime/dist/server.js"], {
    env: {
      ...process.env,
      DATABASE_URL: "",
      PORT: "0",
      REALTIME_HOST: "127.0.0.1",
      VS_REDIS_NAMESPACE: namespace,
    },
    stdio: ["ignore", "pipe", "inherit"],
  });
  const [line] = await Promise.race([
    once(server.stdout, "data"),
    once(server, "exit").then(() => {
      throw new Error("Realtime exited before listening");
    }),
  ]);
  return `ws://127.0.0.1:${line.toString().trim().split(":").at(-1)}`;
}
function join(base, ingest = false) {
  const ws = new WebSocket(
    `${base}/${ingest ? "ingest" : "stream"}/${room}`,
    ingest
      ? {
          headers: {
            authorization: `Bearer ${process.env.INGEST_TOKEN || "dev-ingest-token"}`,
          },
        }
      : {},
  );
  sockets.push(ws);
  const seen = [];
  ws.on("message", (raw) => seen.push(JSON.parse(raw)));
  return {
    ws,
    seen,
    send: (value) => ws.send(JSON.stringify(value)),
    latest: () => seen.findLast((p) => p.channel === "snapshot"),
  };
}
async function wait(fn) {
  for (let i = 0; i < 150; i++) {
    const value = await fn();
    if (value) return value;
    await delay(25);
  }
  throw new Error("Timed out waiting for fixture state");
}
try {
  let base = await start();
  const a = join(base);
  const b = join(base);
  const host = join(base, true);
  await wait(
    () =>
      a.latest() && b.latest() && host.seen.some((e) => e.channel === "ready"),
  );
  const live = JSON.parse(await inspect.get(`${prefix}live:${room}`));
  assert.ok(live.startedAt > 0 && live.viewers === 2);
  assert.ok((await inspect.ttl(`${prefix}live:${room}`)) <= 70);
  const fake = "sk-" + "SyntheticABC123".repeat(3);
  a.send({ channel: "coprompt", text: `Make a fixture ${fake}` });
  const entry = await wait(() => b.latest()?.coPrompts[0]);
  assert.equal(entry.text, "Make a fixture [REDACTED]");
  b.send({ channel: "vote", id: entry.id });
  b.send({ channel: "vote", id: entry.id });
  await wait(() => a.latest()?.coPrompts[0].votes === 2);
  host.send({ channel: "accept_coprompt", payload: { id: entry.id } });
  await wait(() => a.latest()?.coPrompts[0].accepted);
  const queue = await inspect.get(`${prefix}queue:${room}`);
  assert.ok(queue.includes("[REDACTED]") && !queue.includes(fake));
  const abuse = join(base);
  await wait(() => abuse.latest());
  const closed = once(abuse.ws, "close");
  for (let i = 0; i < 13; i++)
    abuse.send({ channel: "not-a-supported-action" });
  assert.equal((await closed)[0], 4429);
  const rates = await inspect.keys(`${prefix}rate:${room}:*`);
  assert.ok(
    (await Promise.all(rates.map((key) => inspect.get(key)))).includes("13"),
  );
  const previous = once(server, "exit");
  server.kill();
  await previous;
  base = await start();
  const after = join(base);
  const restored = await wait(() => after.latest());
  assert.equal(restored.startedAt, null);
  assert.equal(restored.coPrompts[0].votes, 2);
  assert.equal(restored.coPrompts[0].accepted, true);
  assert.equal(restored.coPrompts[0].votedByMe, false);
  console.log(
    "PASS: Redis live heartbeat state, rate cap, scrubbed queue, duplicate vote suppression and restart recovery",
  );
} finally {
  for (const ws of sockets) ws.terminate();
  if (server && server.exitCode === null && server.signalCode === null) {
    const done = once(server, "exit");
    server.kill();
    await done;
  }
  const keys = await inspect.keys(`${prefix}*`);
  if (keys.length) await inspect.del(...keys);
  await inspect.quit();
}
