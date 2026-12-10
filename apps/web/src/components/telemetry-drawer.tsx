"use client";

import { useState } from "react";
import { Badge } from "./ui/badge";
import type { DiffHunk, PromptFeedItem, AgentStatus } from "@/lib/types";

const STATUS_TONE: Record<AgentStatus, "shield" | "warn" | "neutral"> = {
  "Agent Thinking": "warn",
  "Applying Diff": "shield",
  "Running Build": "warn",
  "Manual Edit": "neutral",
};

export function TelemetryDrawer({
  prompts,
  diffs,
  status,
  demo,
  connected,
}: {
  prompts: PromptFeedItem[];
  diffs: DiffHunk[];
  status: AgentStatus | null;
  demo: boolean;
  connected: boolean;
}) {
  const [open, setOpen] = useState(true);
  return (
    <section className="rounded-lg border border-edge bg-surface">
      <button
        onClick={() => setOpen((o) => !o)}
        className="flex w-full items-center justify-between px-4 py-3 text-left"
      >
        <div className="flex items-center gap-3">
          <h2 className="text-sm font-semibold text-zinc-100">Telemetry</h2>
          {status && <Badge tone={STATUS_TONE[status]}>{status}</Badge>}
          {!connected && (
            <Badge tone="neutral">
              {demo ? "sample feed" : "disconnected"}
            </Badge>
          )}
        </div>
        <span className="text-zinc-500">{open ? "−" : "+"}</span>
      </button>
      {open && (
        <div className="grid gap-4 border-t border-edge p-4 md:grid-cols-2">
          <div>
            <div className="mb-2 flex items-center justify-between">
              <h3 className="text-xs font-semibold uppercase tracking-wide text-zinc-400">
                Shared prompts
              </h3>
            </div>
            <ul className="space-y-2">
              {prompts.length === 0 && (
                <li className="text-xs text-zinc-500">
                  No shared prompts yet.
                </li>
              )}
              {prompts.map((p) => (
                <li
                  key={p.id}
                  className="rounded-md border border-edge bg-base p-2"
                >
                  <div className="mb-1 flex items-center gap-2">
                    <Badge tone="neutral">{p.model}</Badge>
                    <span className="text-[10px] text-zinc-500">
                      {new Date(p.at).toLocaleTimeString()}
                    </span>
                  </div>
                  <p className="whitespace-pre-wrap break-words font-mono text-xs text-zinc-200">
                    {p.text}
                  </p>
                </li>
              ))}
            </ul>
          </div>
          <div>
            <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-zinc-400">
              Shared diffs
            </h3>
            <ul className="space-y-2">
              {diffs.length === 0 && (
                <li className="text-xs text-zinc-500">No shared diffs yet.</li>
              )}
              {diffs.map((d) => (
                <li
                  key={d.id}
                  className="rounded-md border border-edge bg-base p-2"
                >
                  <div className="mb-1 flex items-center gap-2 text-[10px] text-zinc-500">
                    <span className="font-mono text-zinc-300">{d.file}</span>
                    <span className="text-shield">+{d.added}</span>
                    <span className="text-danger">-{d.removed}</span>
                  </div>
                  <pre className="scrollbar-thin overflow-x-auto font-mono text-xs text-zinc-300">
                    {d.patch}
                  </pre>
                </li>
              ))}
            </ul>
          </div>
        </div>
      )}
    </section>
  );
}
