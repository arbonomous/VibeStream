"use client";

import { useState, useEffect } from "react";
import Link from "next/link";
import { LivePlayer } from "@/components/live-player";
import { TelemetryDrawer } from "@/components/telemetry-drawer";
import { RoomArchive } from "@/components/room-archive";
import { ChatPanel } from "@/components/chat-panel";
import { Badge } from "@/components/ui/badge";
import { ChaptersBar } from "@/components/chapters-bar";
import { useRealtime } from "@/lib/realtime";
import {
  DEMO_COPROMPTS,
  DEMO_DIFFS,
  DEMO_PROMPT_FEED,
  DEMO_CHAPTERS,
} from "@/lib/demo-data";
import type { StreamSummary } from "@/lib/types";

export function WatchRoom({
  stream,
  demoMode,
  gated,
}: {
  stream: StreamSummary;
  demoMode: boolean;
  gated: boolean;
}) {
  const [code, setCode] = useState<string>();
  const [draft, setDraft] = useState("");
  const [error, setError] = useState("");
  const [checking, setChecking] = useState(false);
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  const locked = gated && code === undefined && !demoMode;
  const { room, connected, notice, send } = useRealtime(
    stream.slug,
    demoMode || locked,
    code,
  );
  const mode =
    connected && room.capture && now - room.capture.observedAt < 6000
      ? room.capture.mode
      : null;
  if (locked)
    return (
      <main className="mx-auto max-w-lg px-4 py-16">
        <Link href="/" className="text-sm text-zinc-400">
          ← Directory
        </Link>
        <form
          className="mt-4 grid gap-4 rounded-lg border border-edge bg-surface p-6"
          onSubmit={async (event) => {
            event.preventDefault();
            const entered = draft.trim();
            setChecking(true);
            setError("");
            try {
              const response = await fetch("/api/token", {
                method: "POST",
                headers: { "content-type": "application/json" },
                body: JSON.stringify({ room: stream.slug, code: entered }),
              });
              if (!response.ok) throw new Error();
              setDraft("");
              setCode(entered);
            } catch {
              setError(
                "The room did not open. Check the room and its access code.",
              );
            } finally {
              setChecking(false);
            }
          }}
        >
          <h1 className="text-xl font-semibold">Join {stream.title}</h1>
          <p className="text-sm text-zinc-400">
            Enter the access code from the host, or leave it blank for an open
            room.
          </p>
          <input
            className="rounded border border-edge bg-base p-2 text-sm"
            aria-label="Room access code"
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            type="password"
            autoComplete="off"
            maxLength={64}
          />
          <button
            className="rounded bg-shield p-2 text-sm font-semibold text-black"
            disabled={checking}
          >
            {checking ? "Checking…" : "Join room"}
          </button>
          {error && (
            <p role="alert" className="text-sm text-red-300">
              {error}
            </p>
          )}
        </form>
      </main>
    );
  return (
    <main className="mx-auto flex max-w-[1500px] flex-col gap-4 px-4 py-4">
      <header className="flex items-center gap-3">
        <Link
          href="/"
          aria-label="Stream directory"
          className="text-zinc-400 hover:text-zinc-200"
        >
          ←
        </Link>
        <h1 className="text-lg font-semibold">{stream.title}</h1>
        {demoMode && <Badge tone="neutral">sample room</Badge>}
        {!demoMode && mode && (
          <Badge
            tone={mode === "private" ? "warn" : "shield"}
            title="Status reported by the broadcaster. OCR may miss sensitive content."
          >
            {mode === "private"
              ? "Private window"
              : "Broadcaster reports scanning"}
          </Badge>
        )}
      </header>
      {notice && (
        <p role="alert" className="text-sm text-red-300">
          {notice}
        </p>
      )}
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_340px]">
        <div className="flex min-w-0 flex-col gap-4">
          {demoMode ? (
            <div className="grid aspect-video place-items-center rounded-lg border border-edge bg-black text-sm text-zinc-400">
              Sample room · no live video
            </div>
          ) : (
            <LivePlayer key={stream.slug} slug={stream.slug} code={code} />
          )}
          {!demoMode && gated && code && (
            <RoomArchive slug={stream.slug} code={code} />
          )}
          <ChaptersBar
            chapters={demoMode ? DEMO_CHAPTERS : room.chapters}
            demo={demoMode}
          />
          <TelemetryDrawer
            prompts={demoMode ? DEMO_PROMPT_FEED : room.prompts}
            diffs={demoMode ? DEMO_DIFFS : room.diffs}
            status={demoMode ? "Agent Thinking" : room.status}
            demo={demoMode}
            connected={connected}
          />
        </div>
        <ChatPanel
          chat={room.chat}
          coPrompts={demoMode ? DEMO_COPROMPTS : room.coPrompts}
          connected={connected}
          demo={demoMode}
          onSendChat={(text) => send({ channel: "chat", text })}
          onSubmitPrompt={(text) => send({ channel: "coprompt", text })}
          onVote={(id) => {
            send({ channel: "vote", id });
          }}
        />
      </div>
    </main>
  );
}
