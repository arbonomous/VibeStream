import { NextRequest, NextResponse } from "next/server";
import { AccessToken } from "livekit-server-sdk";

/**
 * Mints a short-lived LiveKit viewer token. Requires LIVEKIT_API_KEY/SECRET
 * (see .env.example). Returns 503 when LiveKit is not configured so the UI
 * can fall back to its "stream offline" state instead of crashing.
 */
export async function POST(req: NextRequest) {
  const { room, identity, role } = (await req.json()) as {
    room?: string;
    identity?: string;
    role?: "viewer" | "publisher";
  };
  if (!room || !identity) {
    return NextResponse.json({ error: "room and identity are required" }, { status: 400 });
  }
  const isPublisher = role === "publisher";
  if (isPublisher) {
    const expected = process.env.PUBLISHER_TOKEN;
    if (expected && req.headers.get("x-publisher-token") !== expected) {
      return NextResponse.json({ error: "publisher not authorized" }, { status: 401 });
    }
  }
  const key = process.env.LIVEKIT_API_KEY;
  const secret = process.env.LIVEKIT_API_SECRET;
  if (!key || !secret) {
    return NextResponse.json({ error: "livekit not configured" }, { status: 503 });
  }
  const at = new AccessToken(key, secret, { identity, ttl: "1h" });
  at.addGrant({ room, roomJoin: true, canPublish: isPublisher, canSubscribe: true });
  return NextResponse.json({ token: await at.toJwt() });
}
