"use client";

import { useState } from "react";
import { Badge } from "./ui/badge";
import { Button } from "./ui/button";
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
  simulated,
}: {
  prompts: PromptFeedItem[];
  diffs: DiffHunk[];
  status: AgentStatus;
  simulated: boolean;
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
          <Badge tone={STATUS_TONE[status]}>{status}</Badge>
          {simulated && <Badge tone="neutral">simulated feed</Badge>}
        </div>
        <span className="text-zinc-500">{open ? "−" : "+"}</span>
      </button>
      {open && (
        <div className="grid gap-4 border-t border-edge p-4 md:grid-cols-2">
          <div>
            <div className="mb-2 flex items-center justify-between">
              <h3 className="text-xs font-semibold uppercase tracking-wide text-zinc-400">Live prompt feed</h3>
              <ForkSnapshotButton />
            </div>
            <ul className="space-y-2">
              {prompts.map((p) => (
                <li key={p.id} className="rounded-md border border-edge bg-base p-2">
                  <div className="mb-1 flex items-center gap-2">
                    <Badge tone="neutral">{p.model}</Badge>
                    <span className="text-[10px] text-zinc-500">{new Date(p.at).toLocaleTimeString()}</span>
                  </div>
                  <p className="font-mono text-xs text-zinc-200">{p.text}</p>
                </li>
              ))}
            </ul>
          </div>
          <div>
            <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-zinc-400">Live diff ticker</h3>
            <ul className="space-y-2">
              {diffs.map((d) => (
                <li key={d.id} className="rounded-md border border-edge bg-base p-2">
                  <div className="mb-1 flex items-center gap-2 text-[10px] text-zinc-500">
                    <span className="font-mono text-zinc-300">{d.file}</span>
                    <span className="text-shield">+{d.added}</span>
                    <span className="text-danger">-{d.removed}</span>
                  </div>
                  <pre className="scrollbar-thin overflow-x-auto font-mono text-xs text-zinc-300">{d.patch}</pre>
                </li>
              ))}
            </ul>
          </div>
        </div>
      )}
    </section>
  );
}

function ForkSnapshotButton() {
  const [state, setState] = useState<"idle" | "done">("idle");
  return (
    <Button
      variant="ghost"
      className="px-2 py-1 text-xs"
      onClick={() => setState("done")}
      title="Downloads a zip of the broadcaster's workspace minus every file the redaction guard marks restricted"
    >
      {state === "done" ? "Snapshot queued (demo)" : "Fork Sanitized Snapshot"}
    </Button>
  );
}
