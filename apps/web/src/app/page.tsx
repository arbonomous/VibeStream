import Link from "next/link";
import { listStreams } from "@/lib/streams";
import { DEMO_STREAMS } from "@/lib/demo-data";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";

export const dynamic = "force-dynamic";
export default async function DirectoryPage() {
  const directory = await listStreams().catch(() => null);
  const publicRooms = directory?.source === "postgres" ? directory.data : [];

  const localRoom = process.env.VS_STREAM_SLUG ?? "frostridge-live";
  const roomSlug = /^[a-z0-9][a-z0-9-]{0,63}$/.test(localRoom)
    ? localRoom
    : "frostridge-live";
  return (
    <main className="mx-auto max-w-6xl px-6 py-10">
      <header className="mb-10 flex flex-col gap-4">
        <div className="flex items-center gap-3">
          <span
            aria-hidden
            className="grid h-8 w-8 place-items-center rounded-md bg-shield font-mono text-lg font-bold text-black"
          >
            ⌁
          </span>
          <h1 className="text-2xl font-bold tracking-tight">VibeStream</h1>
        </div>
        <p className="max-w-xl text-sm text-zinc-400">
          Watch developers build live. The broadcaster shares a selected window
          and scans frames for sensitive text before sending them. OCR can miss
          text, so keep private content out of the shared window.
        </p>
        {!process.env.DATABASE_URL && (
          <Link
            href={`/watch/${roomSlug}`}
            className="w-fit rounded-md bg-shield px-4 py-2 text-sm font-semibold text-black"
          >
            Open watch room
          </Link>
        )}
      </header>
      {publicRooms.length > 0 && (
        <section className="mb-10">
          <h2 className="mb-3 text-sm font-semibold uppercase tracking-wide text-zinc-400">
            Open rooms
          </h2>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {publicRooms.map((room) => (
              <Link key={room.id} href={`/watch/${room.slug}`}>
                <Card className="h-full hover:border-shield/50">
                  <h3 className="font-semibold">{room.title}</h3>
                  {room.live && (
                    <Badge tone="warn" className="mt-2">
                      Live
                    </Badge>
                  )}
                  <p className="mt-2 text-xs text-zinc-400">{room.streamer}</p>
                </Card>
              </Link>
            ))}
          </div>
        </section>
      )}
      <h2 className="mb-2 text-sm font-semibold uppercase tracking-wide text-zinc-400">
        Sample rooms
      </h2>
      <p className="mb-4 text-xs text-zinc-500">
        Example prompts and chapters. These rooms do not connect to live video
        or chat.
      </p>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {DEMO_STREAMS.map((s) => (
          <Link href={`/watch/${s.slug}?demo=1`} key={s.id}>
            <Card className="h-full transition-colors hover:border-shield/50">
              <div className="mb-3">
                <Badge tone="neutral">Sample</Badge>
              </div>
              <h3 className="mb-3 font-semibold leading-snug">{s.title}</h3>
              <div className="flex flex-wrap gap-1.5">
                {s.stack.map((t) => (
                  <Badge key={t} tone="neutral">
                    {t}
                  </Badge>
                ))}
              </div>
            </Card>
          </Link>
        ))}
      </div>
    </main>
  );
}
