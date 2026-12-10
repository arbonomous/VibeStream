"use client";

import Link from "next/link";
import { LivePlayer } from "@/components/live-player";
import { TelemetryDrawer } from "@/components/telemetry-drawer";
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
}: {
  stream: StreamSummary;
  demoMode: boolean;
}) {
  const { room, connected, send } = useRealtime(stream.slug, demoMode);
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
      </header>
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_340px]">
        <div className="flex min-w-0 flex-col gap-4">
          {demoMode ? (
            <div className="grid aspect-video place-items-center rounded-lg border border-edge bg-black text-sm text-zinc-400">
              Sample room · no live video
            </div>
          ) : (
            <LivePlayer key={stream.slug} slug={stream.slug} />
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
