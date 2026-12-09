"use client";

import { Badge } from "./ui/badge";
import type { VodChapter } from "@/lib/demo-data";

/** Smart VOD chapters: prompt submissions and successful builds, so replay
 * viewers can skip LLM dead air. Populated from vod_chapters when the stream
 * has a recording; demo entries shown otherwise. */
export function ChaptersBar({ chapters, simulated }: { chapters: VodChapter[]; simulated: boolean }) {
  return (
    <section className="rounded-lg border border-edge bg-surface p-3">
      <div className="mb-2 flex items-center gap-2">
        <h2 className="text-xs font-semibold uppercase tracking-wide text-zinc-400">Smart VOD Chapters</h2>
        {simulated && <Badge tone="neutral">demo</Badge>}
      </div>
      <ol className="flex flex-wrap gap-2">
        {chapters.map((c) => (
          <li key={c.id}>
            <button className="flex items-center gap-2 rounded-md border border-edge bg-base px-2.5 py-1 text-xs hover:border-shield/50">
              <span className={c.kind === "build_succeeded" ? "text-shield" : "text-warn"}>
                {c.kind === "build_succeeded" ? "✓" : "⌁"}
              </span>
              <span className="text-zinc-200">{c.label}</span>
              <span className="font-mono text-zinc-500">{formatOffset(c.offsetSeconds)}</span>
            </button>
          </li>
        ))}
      </ol>
    </section>
  );
}

function formatOffset(s: number) {
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${m}:${String(r).padStart(2, "0")}`;
}
