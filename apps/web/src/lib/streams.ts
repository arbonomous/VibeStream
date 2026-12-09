import { getDb } from "./db";
import { streams } from "./db/schema";
import { DEMO_STREAMS } from "./demo-data";
import type { StreamSummary } from "./types";

/** List streams from Postgres when configured, otherwise demo data. */
export async function listStreams(): Promise<{ data: StreamSummary[]; source: "postgres" | "demo" }> {
  const db = getDb();
  if (!db) return { data: DEMO_STREAMS, source: "demo" };
  const rows = await db.select().from(streams);
  return {
    data: rows.map((r) => ({
      id: r.id,
      slug: r.slug,
      title: r.title,
      streamer: r.userId,
      live: r.live,
      viewers: 0,
      shieldActive: r.live,
      stack: r.stack,
      startedAt: r.startedAt?.toISOString() ?? null,
    })),
    source: "postgres",
  };
}

export async function getStreamBySlug(slug: string): Promise<{ data: StreamSummary | null; source: "postgres" | "demo" }> {
  const { data, source } = await listStreams();
  return { data: data.find((s) => s.slug === slug) ?? null, source };
}
