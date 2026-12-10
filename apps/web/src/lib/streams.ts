import { getDb } from "./db";
import { and, eq, isNull } from "drizzle-orm";
import { roomAccess, users, streams } from "./db/schema";
import { DEMO_STREAMS } from "./demo-data";
import type { StreamSummary } from "./types";

/** List streams from Postgres when configured, otherwise demo data. */
export async function listStreams(): Promise<{
  data: StreamSummary[];
  source: "postgres" | "demo";
}> {
  const db = getDb();
  if (!db) return { data: DEMO_STREAMS, source: "demo" };
  const now = Date.now();
  const rows = await db
    .select({ stream: streams, displayName: users.displayName })
    .from(streams)
    .innerJoin(
      roomAccess,
      and(eq(roomAccess.slug, streams.slug), isNull(roomAccess.codeHash)),
    )
    .innerJoin(users, eq(users.id, streams.userId));
  return {
    data: rows.map(({ stream: r, displayName }) => ({
      id: r.id,
      slug: r.slug,
      title: r.title,
      streamer: displayName,
      live:
        r.live && !!r.lastCaptureAt && now - r.lastCaptureAt.getTime() < 12_000,
      viewers: 0,
      shieldActive: false,
      stack: r.stack,
      startedAt: r.startedAt?.toISOString() ?? null,
    })),
    source: "postgres",
  };
}

export async function getStreamBySlug(
  slug: string,
): Promise<{ data: StreamSummary | null; source: "postgres" | "demo" }> {
  const { data, source } = await listStreams();
  return { data: data.find((s) => s.slug === slug) ?? null, source };
}
