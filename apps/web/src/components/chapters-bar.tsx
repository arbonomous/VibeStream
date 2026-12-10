import { Badge } from "./ui/badge";
import type { Chapter } from "@/lib/types";

export function ChaptersBar({
  chapters,
  demo,
}: {
  chapters: Chapter[];
  demo: boolean;
}) {
  return (
    <section className="rounded-lg border border-edge bg-surface p-3">
      <div className="mb-2 flex items-center gap-2">
        <h2 className="text-xs font-semibold uppercase tracking-wide text-zinc-400">
          Session chapters
        </h2>
        {demo && <Badge tone="neutral">sample</Badge>}
      </div>
      {chapters.length === 0 && (
        <p className="text-xs text-zinc-400">
          Shared prompts and build milestones will appear here.
        </p>
      )}
      {chapters.length > 0 && (
        <ol className="flex flex-wrap gap-2">
          {chapters.map((c) => (
            <li
              key={c.id}
              className="flex items-center gap-2 break-all rounded-md border border-edge bg-base px-2.5 py-1 text-xs"
            >
              <span
                aria-hidden
                className={
                  c.kind === "build_succeeded" ? "text-shield" : "text-warn"
                }
              >
                {c.kind === "build_succeeded" ? "✓" : "⌁"}
              </span>
              <span className="text-zinc-200">{c.label}</span>
              <span className="font-mono text-zinc-400">
                {formatOffset(c.offsetSeconds)}
              </span>
            </li>
          ))}
        </ol>
      )}
      <p className="mt-2 text-[11px] text-zinc-500">
        Time since the broadcaster went live. Live video cannot be rewound.
      </p>
    </section>
  );
}

function formatOffset(s: number) {
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}
