import { NextResponse } from "next/server";
import { listStreams } from "@/lib/streams";

export const dynamic = "force-dynamic";

const headers = { "cache-control": "no-store" };

export async function GET() {
  try {
    const { data, source } = await listStreams();
    return NextResponse.json({ streams: data, source }, { headers });
  } catch {
    return NextResponse.json(
      { error: "Streams unavailable" },
      { status: 503, headers },
    );
  }
}
