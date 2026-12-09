import { createServer } from "node:http";
import { WebSocketServer, WebSocket } from "ws";
import { scrubText } from "@vibestream/redaction-core";

/**
 * VibeStream realtime hub: one WebSocket room per stream slug carrying chat,
 * co-prompt voting, scrubbed diff ticker, prompt feed and agent status.
 *
 * Everything inbound is scrubbed with @vibestream/redaction-core before it is
 * stored or rebroadcast, so a secret can never fan out to viewers even if a
 * broadcaster-side filter is bypassed.
 *
 * State is in-memory for local dev. Redis (REDIS_URL) is the intended
 * backing store for rate limits and voting queues in production; see
 * docker-compose.yml and README "Scaling".
 */

interface Client { ws: WebSocket; room: string; user: string }
interface CoPrompt { id: string; text: string; author: string; votes: number }

const rooms = new Map<string, Set<Client>>();
const coPromptsByRoom = new Map<string, CoPrompt[]>();
const PORT = Number(process.env.PORT ?? 8787);

const server = createServer((req, res) => {
  if (req.url === "/healthz") {
    res.writeHead(200, { "content-type": "application/json" });
    res.end(JSON.stringify({ ok: true, rooms: rooms.size }));
    return;
  }
  res.writeHead(404).end();
});

const wss = new WebSocketServer({ server });

const INGEST_TOKEN = process.env.INGEST_TOKEN ?? "dev-ingest-token";

wss.on("connection", (ws, req) => {
  const url = new URL(req.url ?? "", "http://localhost");
  const pathname = url.pathname;
  // Broadcaster telemetry ingest: /ingest/:slug?token=...
  const ingest = /^\/ingest\/([a-z0-9-]+)$/i.exec(pathname);
  if (ingest) {
    if (url.searchParams.get("token") !== INGEST_TOKEN) {
      ws.close(4401, "bad ingest token");
      return;
    }
    const room = ingest[1]!;
    ws.on("message", (raw) => {
      let msg: { channel?: string; payload?: unknown };
      try {
        msg = JSON.parse(String(raw));
      } catch {
        return;
      }
      // Re-scrub every telemetry payload before it reaches viewers.
      const clean = JSON.parse(scrubText(JSON.stringify(msg.payload ?? {})).text);
      if (msg.channel === "diff") broadcast(room, { channel: "diff", diff: clean });
      else if (msg.channel === "prompt") broadcast(room, { channel: "prompt", prompt: clean });
      else if (msg.channel === "status") broadcast(room, { channel: "status", status: clean });
    });
    return;
  }

  const match = /^\/stream\/([a-z0-9-]+)$/i.exec(pathname);
  if (!match) {
    ws.close(4404, "unknown room");
    return;
  }
  const room = match[1]!;
  const client: Client = { ws, room, user: `viewer-${Math.random().toString(36).slice(2, 8)}` };
  let clients = rooms.get(room);
  if (!clients) rooms.set(room, (clients = new Set()));
  clients.add(client);
  send(client, { channel: "coprompts", coPrompts: coPromptsByRoom.get(room) ?? [] });

  ws.on("message", (raw) => {
    let msg: { channel?: string; text?: string; id?: string };
    try {
      msg = JSON.parse(String(raw));
    } catch {
      return;
    }
    if (msg.channel === "chat" && typeof msg.text === "string") {
      const clean = scrubText(msg.text).text.slice(0, 500);
      if (!clean.trim()) return;
      broadcast(room, {
        channel: "chat",
        message: { id: crypto.randomUUID(), user: client.user, text: clean, at: new Date().toISOString() },
      });
    } else if (msg.channel === "coprompt" && typeof msg.text === "string") {
      const clean = scrubText(msg.text).text.slice(0, 280);
      if (!clean.trim()) return;
      const list = coPromptsByRoom.get(room) ?? [];
      list.push({ id: crypto.randomUUID(), text: clean, author: client.user, votes: 1 });
      coPromptsByRoom.set(room, list);
      broadcast(room, { channel: "coprompts", coPrompts: list });
    } else if (msg.channel === "vote" && typeof msg.id === "string") {
      const list = coPromptsByRoom.get(room) ?? [];
      const target = list.find((p) => p.id === msg.id);
      if (target) {
        target.votes += 1;
        broadcast(room, { channel: "coprompts", coPrompts: list });
      }
    }
    // Broadcaster telemetry (diff/prompt/status) is ingested in Phase 4 by
    // the desktop companion on /ingest with a per-stream token.
  });

  ws.on("close", () => {
    clients!.delete(client);
    if (clients!.size === 0) rooms.delete(room);
  });
});

function send(client: Client, payload: unknown) {
  if (client.ws.readyState === WebSocket.OPEN) client.ws.send(JSON.stringify(payload));
}

function broadcast(room: string, payload: unknown) {
  const data = JSON.stringify(payload);
  for (const c of rooms.get(room) ?? []) {
    if (c.ws.readyState === WebSocket.OPEN) c.ws.send(data);
  }
}

server.listen(PORT, () => {
  console.log(`[realtime] listening on :${PORT}`);
});
