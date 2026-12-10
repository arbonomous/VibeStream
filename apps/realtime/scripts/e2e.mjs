import assert from "node:assert/strict";
import { once } from "node:events";
import { spawn } from "node:child_process";
import { setTimeout as wait } from "node:timers/promises";
import WebSocket from "ws";

const server = spawn(
  process.execPath,
  [new URL("../dist/server.js", import.meta.url).pathname],
  {
    env: {
      ...process.env,
      PORT: "0",
      REALTIME_HOST: "127.0.0.1",
      INGEST_TOKEN: "fixture-ingest-token",
    },
    stdio: ["ignore", "pipe", "inherit"],
  },
);
const clients = [];
async function until(fn) {
  const end = Date.now() + 4000;
  while (Date.now() < end) {
    const value = fn();
    if (value) return value;
    await wait(20);
  }
  throw new Error("Expected room event did not arrive");
}
function connect(address, headers) {
  const ws = new WebSocket(address, { headers });
  clients.push(ws);
  const got = [];
  ws.on("message", (data) => got.push(JSON.parse(data)));
  return {
    ws,
    got,
    last: () => got.findLast((m) => m.channel === "snapshot"),
    send: (channel, body) => ws.send(JSON.stringify({ channel, ...body })),
  };
}

try {
  const [data] = await once(server.stdout, "data");
  const base = `ws://127.0.0.1:${String(data).trim().split(":").at(-1)}`;
  const a = connect(`${base}/stream/e2e`);
  const b = connect(`${base}/stream/e2e`);
  const other = connect(`${base}/stream/other`);
  const wrong = connect(`${base}/ingest/e2e`, {
    Authorization: "Bearer wrong",
  });
  assert.equal((await once(wrong.ws, "close"))[0], 4401);
  const ingest = connect(`${base}/ingest/e2e`, {
    Authorization: "Bearer fixture-ingest-token",
  });
  await until(
    () =>
      ingest.got.some((m) => m.channel === "ready") &&
      a.last() &&
      b.last() &&
      other.last(),
  );
  const secret = "sk-" + "E2EtestKEY".repeat(3);
  a.send("chat", { text: `hello ${secret}` });
  a.send("coprompt", { text: "Add rain physics" });
  a.send("build_succeeded", { payload: { label: "Viewer cannot send this" } });
  ingest.ws.send("null");
  ingest.send("prompt", {
    payload: {
      text: `Update the rain UI, never expose ${secret}`,
      model: `Fixture ${secret}`,
    },
  });
  ingest.send("diff", {
    payload: {
      file: `src/demo.ts ${secret}`,
      patch: `+ const value = '${secret}';`,
    },
  });
  ingest.send("status", { payload: "Running Build" });
  ingest.send("build_succeeded", { payload: { label: "Unit checks passed" } });
  const [suggestion] = (
    await until(() => b.last()?.coPrompts.length && b.last())
  ).coPrompts;
  b.send("vote", { id: suggestion.id });
  b.send("vote", { id: suggestion.id });
  const state = await until(() => {
    const current = b.last();
    return (
      current?.chat.length === 1 &&
      current.diffs.length === 1 &&
      current.chapters.length === 2 &&
      current.coPrompts[0]?.votes === 2 &&
      current.status === "Running Build" &&
      current
    );
  });
  assert.equal(state.coPrompts[0].votedByMe, true);
  b.send("accept_coprompt", { payload: { id: suggestion.id } });
  await until(() =>
    ingest.got.some(
      (event) =>
        event.channel === "suggestions" &&
        event.entries.some(
          (item) => item.id === suggestion.id && item.votes === 2,
        ),
    ),
  );
  assert.ok(!b.last().coPrompts[0].accepted);
  ingest.send("accept_coprompt", { payload: { id: suggestion.id } });
  await until(
    () => a.last()?.coPrompts[0]?.accepted && b.last()?.coPrompts[0]?.accepted,
  );

  assert.equal(state.diffs[0].added, 1);
  assert.deepEqual(
    state.chapters.map((x) => x.kind),
    ["prompt_submitted", "build_succeeded"],
  );
  assert.equal(state.chapters[1].label, "Unit checks passed");
  assert.ok(!JSON.stringify(state).includes(secret));
  assert.ok(state.prompts[0].text.includes("[REDACTED]"));
  assert.ok(state.chat[0].text.includes("[REDACTED]"));
  assert.equal(other.last().chat.length, 0);
  assert.equal(other.last().chapters.length, 0);
  const late = connect(`${base}/stream/e2e`);
  await until(() => late.last()?.chat.length === 1);
  assert.equal(late.last().chapters.length, 2);
  for (let i = 0; i < 14; i++) ingest.send("status", { payload: "Applying Diff" });
  ingest.send("status", { payload: "Manual Edit" });
  await until(() => late.last()?.status === "Manual Edit");
  assert.equal(ingest.ws.readyState, WebSocket.OPEN);
  const flood = connect(`${base}/stream/e2e`);
  await until(() => flood.last());
  const floodClosed = once(flood.ws, "close");
  for (let i = 0; i < 13; i++) flood.send("not-a-supported-action", {});
  assert.equal((await floodClosed)[0], 4429);
  ingest.ws.close();
  await until(() => late.last()?.startedAt === null);
  console.log(
    "PASS: authorization, room isolation, real chat + suggestions, duplicate vote rejection, redacted prompt/diff metadata and content, status, chapters, reconnect history, publisher stop",
  );
} finally {
  for (const ws of clients) ws.terminate();
  server.kill();
}
