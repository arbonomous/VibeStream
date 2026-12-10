"use client";

import { useState } from "react";
import { Badge } from "./ui/badge";
import { Button } from "./ui/button";
import { scrubText } from "@vibestream/redaction-core";
import type { ChatMessage, CoPrompt } from "@/lib/types";

export function ChatPanel({
  chat,
  coPrompts,
  connected,
  demo,
  onSendChat,
  onSubmitPrompt,
  onVote,
}: {
  chat: ChatMessage[];
  coPrompts: CoPrompt[];
  connected: boolean;
  demo: boolean;
  onSendChat: (text: string) => boolean;
  onSubmitPrompt: (text: string) => boolean;
  onVote: (id: string) => void;
}) {
  const [draft, setDraft] = useState("");
  const [promptDraft, setPromptDraft] = useState("");

  function submitChat() {
    // Viewer-side scrub as a second line of defense: nobody should be able
    // to paste a key into chat either.
    const clean = scrubText(draft).text.trim();
    if (!clean) return;
    if (onSendChat(clean)) setDraft("");
  }

  function submitPrompt() {
    const clean = scrubText(promptDraft).text.trim();
    if (!clean) return;
    if (onSubmitPrompt(clean)) setPromptDraft("");
  }

  return (
    <aside className="flex h-full flex-col gap-4">
      <section className="flex min-h-0 flex-1 flex-col rounded-lg border border-edge bg-surface">
        <header className="flex items-center justify-between border-b border-edge px-3 py-2">
          <h2 className="text-sm font-semibold">Chat</h2>
          <Badge tone={connected ? "shield" : "neutral"}>
            {connected ? "connected" : demo ? "sample" : "offline"}
          </Badge>
        </header>
        <ul className="scrollbar-thin h-52 min-h-28 flex-1 space-y-2 overflow-y-auto p-3">
          {chat.length === 0 && (
            <li className="text-xs text-zinc-500">No messages yet.</li>
          )}
          {chat.map((m) => (
            <li key={m.id} className="text-xs">
              <span className="font-semibold text-shield">{m.user}</span>{" "}
              <span className="break-words text-zinc-200">{m.text}</span>
            </li>
          ))}
        </ul>
        <div className="border-t border-edge p-2">
          <div className="flex gap-2">
            <input
              aria-label="Chat message"
              maxLength={500}
              disabled={!connected}
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && submitChat()}
              placeholder="Message (secrets auto-scrubbed)"
              className="min-w-0 flex-1 rounded-md border border-edge bg-base px-2 py-1.5 text-xs outline-none focus:border-shield"
            />
            <Button
              className="px-3 py-1.5 text-xs"
              disabled={!connected}
              onClick={submitChat}
            >
              Send
            </Button>
          </div>
        </div>
      </section>

      <section className="rounded-lg border border-edge bg-surface">
        <header className="border-b border-edge px-3 py-2">
          <h2 className="text-sm font-semibold">Co-Prompt Queue</h2>
          <p className="text-[10px] text-zinc-500">
            Suggest an idea or vote for one you like.
          </p>
        </header>
        <ol className="space-y-2 p-3">
          {coPrompts.length === 0 && (
            <li className="text-xs text-zinc-500">No suggestions yet.</li>
          )}
          {[...coPrompts]
            .sort((a, b) => b.votes - a.votes)
            .map((c, i) => (
              <li
                key={c.id}
                className="flex items-start gap-2 rounded-md border border-edge bg-base p-2"
              >
                <button
                  disabled={!connected || c.votedByMe || c.accepted}
                  aria-label={`Upvote ${c.text}`}
                  onClick={() => onVote(c.id)}
                  className="flex flex-col items-center rounded border border-edge px-1.5 py-0.5 text-xs text-warn hover:border-warn"
                  title="Upvote"
                >
                  ▲<span>{c.votes}</span>
                </button>
                <div className="min-w-0">
                  <p className="break-words font-mono text-xs text-zinc-200">
                    {c.text}
                  </p>
                  <p className="text-[10px] text-zinc-500">
                    {c.accepted ? "accepted · " : i === 0 ? "winning · " : ""}by{" "}
                    {c.author}
                  </p>
                </div>
              </li>
            ))}
        </ol>
        <div className="border-t border-edge p-2">
          <div className="flex gap-2">
            <input
              aria-label="Prompt suggestion"
              maxLength={280}
              disabled={!connected}
              value={promptDraft}
              onChange={(e) => setPromptDraft(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && submitPrompt()}
              placeholder="Suggest a prompt..."
              className="min-w-0 flex-1 rounded-md border border-edge bg-base px-2 py-1.5 text-xs outline-none focus:border-shield"
            />
            <Button
              variant="ghost"
              className="px-3 py-1.5 text-xs"
              disabled={!connected}
              onClick={submitPrompt}
            >
              Queue
            </Button>
          </div>
        </div>
      </section>
    </aside>
  );
}
