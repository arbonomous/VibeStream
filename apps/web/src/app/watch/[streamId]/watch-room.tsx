"use client";

import { useState } from "react";
import Link from "next/link";
import { LivePlayer } from "@/components/live-player";
import { TelemetryDrawer } from "@/components/telemetry-drawer";
import { ChatPanel } from "@/components/chat-panel";
import { Badge } from "@/components/ui/badge";
import { ChaptersBar } from "@/components/chapters-bar";
import { useRealtime } from "@/lib/realtime";
import { DEMO_COPROMPTS, DEMO_DIFFS, DEMO_PROMPT_FEED, DEMO_CHAPTERS } from "@/lib/demo-data";
import type { StreamSummary } from "@/lib/types";

export function WatchRoom({ stream, demoMode }: { stream: StreamSummary; demoMode: boolean }) {
  const { state, send } = useRealtime(stream.slug, {
    chat: [],
    coPrompts: DEMO_COPROMPTS,
    diffs: DEMO_DIFFS,
    prompts: DEMO_PROMPT_FEED,
    status: "Agent Thinking",
  });
  const [localChat, setLocalChat] = useState(state.chat);
  const [coPrompts, setCoPrompts] = useState(state.coPrompts);

  const chat = state.connected ? state.chat : localChat;
  const prompts = state.connected ? state.coPrompts : coPrompts;

  return (
    <main className="mx-auto flex max-w-[1500px] flex-col gap-4 px-4 py-4">
      <header className="flex items-center gap-3">
        <Link href="/" className="text-zinc-500 hover:text-zinc-200">←</Link>
        <h1 className="text-lg font-semibold">{stream.title}</h1>
        {stream.live && <Badge tone="danger">LIVE</Badge>}
        {demoMode && <Badge tone="neutral">demo stream</Badge>}
      </header>

      <div className="grid gap-4 lg:grid-cols-[1fr_340px]">
        <div className="flex flex-col gap-4">
          <LivePlayer slug={stream.slug} shieldActive={stream.shieldActive} />
          <ChaptersBar chapters={DEMO_CHAPTERS} simulated={demoMode} />
          <TelemetryDrawer
            prompts={state.prompts}
            diffs={state.diffs}
            status={state.status}
            simulated={!state.connected}
          />
        </div>
        <ChatPanel
          chat={chat}
          coPrompts={prompts}
          connected={state.connected}
          onSendChat={(text) => {
            if (state.connected) send({ channel: "chat", text });
            else setLocalChat((c) => [...c, { id: crypto.randomUUID(), user: "you", text, at: new Date().toISOString() }]);
          }}
          onSubmitPrompt={(text) => {
            if (state.connected) send({ channel: "coprompt", text });
            else setCoPrompts((c) => [...c, { id: crypto.randomUUID(), text, author: "you", votes: 1 }]);
          }}
          onVote={(id) => {
            if (state.connected) send({ channel: "vote", id });
            else setCoPrompts((c) => c.map((p) => (p.id === id ? { ...p, votes: p.votes + 1 } : p)));
          }}
        />
      </div>
    </main>
  );
}
