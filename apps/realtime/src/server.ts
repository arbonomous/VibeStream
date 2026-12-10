import { RedisState } from "./redis-state.js";
import { createServer } from "node:http";
import { randomUUID, timingSafeEqual } from "node:crypto";
import { WebSocketServer, WebSocket } from "ws";
import {
  canJoin,
  chatHistory,
  storeChat,
  touchStream,
  finishStream,
} from "@vibestream/rooms";
import { scrubText } from "@vibestream/redaction-core";

const MAX_ROOMS = 200;
const RETAIN_MS = 60 * 60 * 1000;
const STATUSES = [
  "Agent Thinking",
  "Applying Diff",
  "Running Build",
  "Manual Edit",
] as const;
type Status = (typeof STATUSES)[number];
type Chat = { id: string; user: string; text: string; at: string };
type Suggestion = {
  id: string;
  text: string;
  author: string;
  voters: Set<string>;
  accepted?: boolean;
};
type Prompt = { id: string; at: string; model: string; text: string };
type Diff = {
  id: string;
  at: string;
  file: string;
  added: number;
  removed: number;
  patch: string;
};
type Chapter = {
  id: string;
  kind: "prompt_submitted" | "build_succeeded";
  label: string;
  offsetSeconds: number;
};
type Room = {
  viewers: Map<WebSocket, string>;
  broadcaster: WebSocket | null;
  started: number | null;
  touched: number;
  chat: Chat[];
  coPrompts: Suggestion[];
  prompts: Prompt[];
  diffs: Diff[];
  chapters: Chapter[];
  status: Status | null;
  capture: { mode: "scanning" | "private"; observedAt: number } | null;
  pending: Promise<void>;
};
const rooms = new Map<string, Room>();
const redis = process.env.REDIS_URL
  ? new RedisState(
      process.env.REDIS_URL,
      process.env.VS_REDIS_NAMESPACE || "local",
    )
  : null;
const port = Number(process.env.PORT ?? 8787);
const host = process.env.REALTIME_HOST ?? "127.0.0.1";
const expected =
  process.env.INGEST_TOKEN ?? (host === "127.0.0.1" ? "dev-ingest-token" : "");
if (!expected || (host !== "127.0.0.1" && expected.length < 24)) {
  throw new Error(
    "Set a private INGEST_TOKEN of at least 24 characters for non-loopback use",
  );
}
const allowedOrigins = new Set(
  (
    process.env.REALTIME_ORIGINS ??
    "http://localhost:3000,http://127.0.0.1:3000"
  )
    .split(",")
    .map((s) => s.trim()),
);

const server = createServer((req, res) => {
  if (req.method === "GET" && req.url === "/healthz") {
    res
      .writeHead(200, { "content-type": "application/json" })
      .end(JSON.stringify({ ok: true }));
    return;
  }
  res.writeHead(404).end();
});
const wss = new WebSocketServer({ server, maxPayload: 16 * 1024 });

function clean(value: unknown, max: number) {
  return typeof value === "string"
    ? scrubText(value).text.trim().slice(0, max)
    : "";
}
function append<T>(items: T[], value: T, limit: number) {
  items.push(value);
  if (items.length > limit) items.shift();
}
function send(ws: WebSocket, value: unknown) {
  if (ws.readyState !== WebSocket.OPEN) return;
  if (ws.bufferedAmount > 512 * 1024) {
    ws.terminate();
    return;
  }
  ws.send(JSON.stringify(value));
}
function liveState(room: Room) {
  return {
    startedAt: room.started,
    viewers: room.viewers.size,
    status: room.status,
  };
}
async function persist(slug: string, room: Room) {
  await redis?.save(slug, {
    ...liveState(room),
    queue: room.coPrompts.map(({ voters, ...p }) => ({
      ...p,
      voters: [...voters],
    })),
  });
}
function snapshot(room: Room) {
  room.touched = Date.now();
  if (room.broadcaster)
    send(room.broadcaster, {
      channel: "suggestions",
      entries: room.coPrompts.map(({ voters, ...item }) => ({
        ...item,
        votes: voters.size,
      })),
    });
  for (const [ws, user] of room.viewers)
    send(ws, {
      channel: "snapshot",
      chat: room.chat,
      prompts: room.prompts,
      diffs: room.diffs,
      chapters: room.chapters,
      status: room.status,
      startedAt: room.started,
      capture: room.capture,
      coPrompts: room.coPrompts.map(({ voters, ...entry }) => ({
        ...entry,
        votes: voters.size,
        votedByMe: voters.has(user),
      })),
    });
}

function authenticateViewer(ws: WebSocket, slug: string): Promise<boolean> {
  return new Promise((resolve) => {
    const finish = (ok: boolean) => {
      clearTimeout(timer);
      ws.off("close", closed);
      resolve(ok);
    };
    const closed = () => finish(false);
    const timer = setTimeout(() => finish(false), 4000);
    ws.once("close", closed);
    ws.once("message", async (raw, binary) => {
      if (binary) {
        finish(false);
        return;
      }
      try {
        const data = JSON.parse(String(raw));
        finish(
          data?.channel === "authorize" &&
            (await canJoin(slug, data.code, false)),
        );
      } catch {
        finish(false);
      }
    });
  });
}

const roomLoads = new Map<string, Promise<Room>>();
async function findRoom(slug: string) {
  const found = rooms.get(slug);
  if (found) return found;
  const starting = roomLoads.get(slug);
  if (starting) return starting;
  if (rooms.size + roomLoads.size >= MAX_ROOMS) return null;
  const load = (async () => {
    const room: Room = {
      viewers: new Map(),
      broadcaster: null,
      started: null,
      touched: Date.now(),
      chat: await chatHistory(slug),
      coPrompts: ((await redis?.loadQueue(slug)) ?? []).map(
        ({ voters, ...p }) => ({ ...p, voters: new Set(voters) }),
      ),
      prompts: [],
      diffs: [],
      chapters: [],
      status: null,
      capture: null,
      pending: Promise.resolve(),
    };
    rooms.set(slug, room);
    return room;
  })();
  roomLoads.set(slug, load);
  try {
    return await load;
  } finally {
    roomLoads.delete(slug);
  }
}

wss.on("connection", async (ws, req) => {
  ws.on("error", () => {
    /* close handler removes the connection */
  });
  const match = /^\/(stream|ingest)\/([a-z0-9][a-z0-9-]{0,63})$/.exec(
    req.url ?? "",
  );
  if (!match) {
    ws.close(4404, "unknown room");
    return;
  }
  const ingest = match[1] === "ingest";
  const slug = match[2]!;
  if (ingest) {
    const token = Buffer.from(req.headers.authorization ?? "");
    const auth = Buffer.from(`Bearer ${expected}`);
    if (token.length !== auth.length || !timingSafeEqual(token, auth)) {
      ws.close(4401, "unauthorized");
      return;
    }
  } else if (req.headers.origin && !allowedOrigins.has(req.headers.origin)) {
    ws.close(4403, "origin not allowed");
    return;
  }
  if (process.env.DATABASE_URL) {
    const allowed = ingest
      ? await canJoin(slug, undefined, false, true).catch(() => false)
      : await authenticateViewer(ws, slug);
    if (!allowed) {
      ws.close(4401, "room access required");
      return;
    }
  } else if (host !== "127.0.0.1") {
    ws.close(4401, "room access unavailable");
    return;
  }
  const active = await findRoom(slug).catch(() => null);
  if (ws.readyState !== WebSocket.OPEN) return;
  if (!active) {
    ws.close(1013, "room temporarily unavailable");
    return;
  }
  const connectionId = randomUUID();
  const user = `viewer-${connectionId.replaceAll("-", "")}`;
  if (ingest) {
    if (active.broadcaster) {
      ws.close(4409, "broadcaster already connected");
      return;
    }
    active.broadcaster = ws;
    active.started = Date.now();
    active.chapters = [];
    active.prompts = [];
    active.diffs = [];
    active.status = null;
    active.capture = null;
  } else {
    if (active.viewers.size >= 100) {
      ws.close(4429, "viewer limit");
      return;
    }
    active.viewers.set(ws, user);
  }
  ws.once("close", () => {
    if (ingest) {
      active.broadcaster = null;
      active.started = null;
      active.status = null;
      active.capture = null;
    } else active.viewers.delete(ws);
    active.pending = active.pending
      .then(async () => {
        if (ingest) await finishStream(slug, connectionId);
        await persist(slug, active);
        snapshot(active);
      })
      .catch(() => {
        snapshot(active);
      });
  });
  active.pending = active.pending
    .then(() => persist(slug, active))
    .catch(() => ws.close(1013, "live state unavailable"));
  await active.pending;
  if (ws.readyState !== WebSocket.OPEN) return;
  if (ingest) send(ws, { channel: "ready" });
  snapshot(active);
  let nextWindow = 0;
  let messages = 0;
  ws.on("message", (raw, binary) => {
    if (binary) return;
    const now = Date.now();
    if (now >= nextWindow) {
      nextWindow = now + 5000;
      messages = 0;
    }
    if (++messages > (ingest ? (redis ? 120 : 60) : redis ? 24 : 12)) {
      ws.close(4429, "message limit");
      return;
    }
    let msg;
    try {
      msg = JSON.parse(String(raw));
    } catch {
      return;
    }
    if (!msg || typeof msg !== "object") return;
    active.pending = active.pending
      .then(async () => {
        if (ws.readyState !== WebSocket.OPEN) return;
        if (
          redis &&
          !(await redis.limit(slug, connectionId, ingest ? 60 : 12).catch(() => false))
        ) {
          ws.close(4429, "message limit or state unavailable");
          return;
        }
        const queueBefore =
          redis && ["coprompt", "vote", "accept_coprompt"].includes(msg.channel)
            ? active.coPrompts.map((q) => ({ ...q, voters: new Set(q.voters) }))
            : null;
        const id = randomUUID();
        const at = new Date(now).toISOString();
        if (ingest) {
          const payload = msg.payload;
          const mark = (kind: Chapter["kind"], label: string) =>
            append(
              active.chapters,
              {
                id,
                kind,
                label,
                offsetSeconds: Math.max(
                  0,
                  Math.floor((now - (active.started ?? now)) / 1000),
                ),
              },
              50,
            );
          if (
            msg.channel === "accept_coprompt" &&
            typeof payload?.id === "string"
          ) {
            const suggestion = active.coPrompts.find(
              (entry) => entry.id === payload.id,
            );
            if (!suggestion || suggestion.accepted) return;
            suggestion.accepted = true;
          } else if (msg.channel === "prompt" && clean(payload?.text, 1600)) {
            const text = clean(payload.text, 1600);
            append(
              active.prompts,
              {
                id,
                at,
                text,
                model: clean(payload.model, 40) || "Shared prompt",
              },
              50,
            );
            mark("prompt_submitted", `Prompt: ${text.slice(0, 72)}`);
          } else if (msg.channel === "diff" && clean(payload?.patch, 2500)) {
            const patch = clean(payload.patch, 2500);
            const lines = patch.split("\n");
            append(
              active.diffs,
              {
                id,
                at,
                patch,
                file: clean(payload.file, 120) || "Shared diff",
                added: lines.filter((line) => /^\+(?!\+\+)/.test(line)).length,
                removed: lines.filter((line) => /^-(?!--)/.test(line)).length,
              },
              30,
            );
          } else if (
            msg.channel === "capture_state" &&
            (payload === "scanning" || payload === "private")
          ) {
            if (active.broadcaster !== ws) return;
            active.capture = { mode: payload, observedAt: Date.now() };
            if (active.started !== null)
              await touchStream(slug, connectionId, active.started).catch(
                () => {},
              );
            snapshot(active);
            return;
          } else if (msg.channel === "status" && STATUSES.includes(payload)) {
            active.status = payload;
          } else if (msg.channel === "build_succeeded") {
            mark(
              "build_succeeded",
              clean(payload?.label, 90) || "Build passed",
            );
          } else return;
        } else if (msg.channel === "chat" && clean(msg.text, 500)) {
          const chat = { id, user, text: clean(msg.text, 500), at };
          await storeChat(slug, chat);
          append(active.chat, chat, 75);
        } else if (msg.channel === "coprompt" && clean(msg.text, 280)) {
          append(
            active.coPrompts,
            {
              id,
              text: clean(msg.text, 280),
              author: user,
              voters: new Set([user]),
            },
            30,
          );
        } else if (msg.channel === "vote" && typeof msg.id === "string") {
          const target = active.coPrompts.find((p) => p.id === msg.id);
          if (!target || target.voters.has(user) || target.voters.size >= 1000)
            return;
          target.voters.add(user);
        } else return;
        try {
          await persist(slug, active);
        } catch (error) {
          if (queueBefore) active.coPrompts = queueBefore;
          throw error;
        }
        snapshot(active);
      })
      .catch(() =>
        send(ws, {
          channel: "error",
          text: "Message could not be saved. Try again shortly.",
        }),
      );
  });
});
const alive = new WeakSet<WebSocket>();
wss.on("connection", (ws) => {
  alive.add(ws);
  ws.on("pong", () => alive.add(ws));
});
setInterval(() => {
  for (const ws of wss.clients) {
    if (!alive.delete(ws)) ws.terminate();
    else ws.ping();
  }
  for (const [slug, room] of rooms) {
    if (redis && (room.broadcaster || room.viewers.size)) {
      room.pending = room.pending
        .then(() => redis.heartbeat(slug, liveState(room)))
        .catch(() => {});
    }
    if (
      !room.broadcaster &&
      !room.viewers.size &&
      Date.now() - room.touched > RETAIN_MS
    )
      rooms.delete(slug);
  }
}, 30_000).unref();
if (redis) await redis.ready();
server.listen(port, host, () => {
  const addr = server.address();
  console.log(
    `[realtime] listening on ${host}:${typeof addr === "object" && addr ? addr.port : port}`,
  );
});
