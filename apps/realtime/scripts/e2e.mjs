/**
 * E2E check for the realtime hub: start `npm run dev -w apps/realtime`,
 * then run `node apps/realtime/scripts/e2e.mjs`. Verifies broadcaster ingest
 * is scrubbed before viewers see it, chat is scrubbed, voting works and a
 * bad ingest token is rejected.
 */
import WebSocket from "ws";

const base = process.env.REALTIME_URL ?? "ws://localhost:8787";
const token = process.env.INGEST_TOKEN ?? "dev-ingest-token";
const slug = "e2e-test";

const viewer = new WebSocket(`${base}/stream/${slug}`);
const ingest = new WebSocket(`${base}/ingest/${slug}?token=${token}`);
const bad = new WebSocket(`${base}/ingest/${slug}?token=wrong`);

const received = [];
viewer.on("message", (d) => received.push(JSON.parse(d)));
let badClosed = null;
bad.on("close", (code, reason) => { badClosed = `${code}:${reason}`; });

await new Promise((r) => ingest.on("open", r));

const secret = "sk-" + "E2EtestKEY".repeat(3);
ingest.send(JSON.stringify({ channel: "prompt", payload: { id: "p1", at: new Date().toISOString(), model: "claude", text: `use key ${secret} here` } }));
ingest.send(JSON.stringify({ channel: "diff", payload: { id: "d1", at: new Date().toISOString(), file: "a.ts", added: 1, removed: 0, patch: `+ const k = "${secret}"` } }));
ingest.send(JSON.stringify({ channel: "status", payload: "Running Build" }));
viewer.send(JSON.stringify({ channel: "chat", text: `my key is ${secret} oops` }));
viewer.send(JSON.stringify({ channel: "coprompt", text: "add rain physics" }));
await new Promise((r) => setTimeout(r, 600));

let fails = 0;
const check = (name, cond) => { console.log(`${cond ? "PASS" : "FAIL"} ${name}`); if (!cond) fails++; };

const promptMsg = received.find((m) => m.channel === "prompt");
const diffMsg = received.find((m) => m.channel === "diff");
const statusMsg = received.find((m) => m.channel === "status");
const chatMsg = received.find((m) => m.channel === "chat");
const cpMsg = [...received].reverse().find((m) => m.channel === "coprompts");

check("viewer received prompt telemetry", !!promptMsg);
check("prompt was scrubbed", promptMsg?.prompt.text.includes("[REDACTED]") && !promptMsg.prompt.text.includes(secret));
check("diff patch was scrubbed", diffMsg?.diff.patch.includes("[REDACTED]") && !diffMsg.diff.patch.includes(secret));
check("status forwarded", statusMsg?.status === "Running Build");
check("chat was scrubbed before rebroadcast", chatMsg?.message.text.includes("[REDACTED]") && !chatMsg.message.text.includes(secret));
check("co-prompt queued + broadcast", cpMsg?.coPrompts.some((p) => p.text === "add rain physics"));
await new Promise((r) => setTimeout(r, 200));
check("bad ingest token rejected (4401)", badClosed?.startsWith("4401"));

console.log(fails === 0 ? "ALL E2E CHECKS PASSED" : `${fails} FAILURES`);
process.exit(fails === 0 ? 0 : 1);
