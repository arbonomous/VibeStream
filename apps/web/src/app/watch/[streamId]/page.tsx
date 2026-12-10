import { notFound } from "next/navigation";
import { DEMO_STREAMS } from "@/lib/demo-data";
import { WatchRoom } from "./watch-room";

export const dynamic = "force-dynamic";

export default async function WatchPage({
  params,
  searchParams,
}: {
  params: Promise<{ streamId: string }>;
  searchParams: Promise<{ demo?: string }>;
}) {
  const { streamId } = await params;
  const { demo } = await searchParams;
  if (!/^[a-z0-9][a-z0-9-]{0,63}$/.test(streamId)) notFound();
  const sample = demo === "1" && DEMO_STREAMS.find((s) => s.slug === streamId);
  return (
    <WatchRoom
      key={`${streamId}:${!!sample}`}
      demoMode={!!sample}
      gated={!!process.env.DATABASE_URL}
      stream={
        sample || {
          id: streamId,
          slug: streamId,
          title: streamId.replace(/-/g, " "),
          streamer: "",
          live: false,
          viewers: 0,
          shieldActive: false,
          stack: [],
          startedAt: null,
        }
      }
    />
  );
}
