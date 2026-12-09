import { NextResponse } from "next/server";
import { listStreams } from "@/lib/streams";

export const dynamic = "force-dynamic";

export async function GET() {
  const { data, source } = await listStreams();
  return NextResponse.json({ streams: data, source });
}
