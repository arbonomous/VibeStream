import Link from "next/link";
import { listStreams } from "@/lib/streams";
import { ShieldBadge } from "@/components/shield-badge";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";

export const dynamic = "force-dynamic";

export default async function DirectoryPage() {
  const { data: streams, source } = await listStreams();
  const live = streams.filter((s) => s.live);
  const offline = streams.filter((s) => !s.live);

  return (
    <main className="mx-auto max-w-6xl px-6 py-10">
      <header className="mb-10 flex flex-col gap-4">
        <div className="flex items-center gap-3">
          <Logo />
          <h1 className="text-2xl font-bold tracking-tight">VibeStream</h1>
          <ShieldBadge active />
        </div>
        <p className="max-w-2xl text-sm text-zinc-400">
          Live streaming for AI-native developers. API keys, <span className="font-mono">.env</span> files and
          private windows are scrubbed on the broadcaster&apos;s machine before a single frame leaves it.
        </p>
        {source === "demo" && <Badge tone="neutral">directory showing demo data - postgres not connected</Badge>}
      </header>

      <h2 className="mb-3 text-sm font-semibold uppercase tracking-wide text-zinc-400">Live now</h2>
      <div className="mb-10 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {live.map((s) => (
          <StreamCard key={s.id} stream={s} />
        ))}
      </div>

      <h2 className="mb-3 text-sm font-semibold uppercase tracking-wide text-zinc-400">Recent / offline</h2>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {offline.map((s) => (
          <StreamCard key={s.id} stream={s} />
        ))}
      </div>
    </main>
  );
}

function StreamCard({ stream: s }: { stream: Awaited<ReturnType<typeof listStreams>>["data"][number] }) {
  return (
    <Link href={`/watch/${s.slug}`}>
      <Card className="h-full transition-colors hover:border-shield/50">
        <div className="mb-3 flex items-center justify-between">
          <span className={s.live ? "text-xs font-semibold text-danger" : "text-xs text-zinc-500"}>
            {s.live ? "● LIVE" : "OFFLINE"}
          </span>
          {s.shieldActive && <ShieldBadge active />}
        </div>
        <h3 className="mb-1 font-semibold leading-snug">{s.title}</h3>
        <p className="mb-3 text-xs text-zinc-500">
          {s.streamer}
          {s.live ? ` · ${s.viewers} watching` : ""}
        </p>
        <div className="flex flex-wrap gap-1.5">
          {s.stack.map((t) => (
            <Badge key={t} tone="neutral">{t}</Badge>
          ))}
        </div>
      </Card>
    </Link>
  );
}

function Logo() {
  return (
    <span className="flex h-8 w-8 items-center justify-center rounded-md bg-shield font-mono text-lg font-bold text-black">
      ⌁
    </span>
  );
}
