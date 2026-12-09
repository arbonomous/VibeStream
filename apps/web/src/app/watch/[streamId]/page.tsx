import { notFound } from "next/navigation";
import { getStreamBySlug } from "@/lib/streams";
import { WatchRoom } from "./watch-room";

export const dynamic = "force-dynamic";

export default async function WatchPage({ params }: { params: Promise<{ streamId: string }> }) {
  const { streamId } = await params;
  const { data: stream, source } = await getStreamBySlug(streamId);
  if (!stream) notFound();
  return <WatchRoom stream={stream} demoMode={source === "demo"} />;
}
