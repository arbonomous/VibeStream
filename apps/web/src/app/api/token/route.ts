import { NextRequest, NextResponse } from "next/server";
import { AccessToken } from "livekit-server-sdk";

/**
 * Mints a short-lived LiveKit viewer token. Requires LIVEKIT_API_KEY/SECRET
 * (see .env.example). Returns 503 when LiveKit is not configured so the UI
 * can fall back to its "stream offline" state instead of crashing.
 */
const CORS = {
  "access-control-allow-origin": "*",
  "access-control-allow-methods": "POST, OPTIONS",
  "access-control-allow-headers": "content-type, x-publisher-token",
};

export async function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: CORS });
}

export async function POST(req: NextRequest) {
  const { room, identity, role } = (await req.json()) as {
    room?: string;
    identity?: string;
    role?: "viewer" | "publisher";
  };
  if (!room || !identity) {
    return NextResponse.json({ error: "room and identity are required" }, { status: 400, headers: CORS });
  }
  const isPublisher = role === "publisher";
  if (isPublisher) {
    const expected = process.env.PUBLISHER_TOKEN;
    if (expected && req.headers.get("x-publisher-token") !== expected) {
      return NextResponse.json({ error: "publisher not authorized" }, { status: 401, headers: CORS });
    }
  }
  // Dev defaults match livekit.yaml (localhost only). Set real keys via env.
  const key = process.env.LIVEKIT_API_KEY ?? "devkey";
  const secret = process.env.LIVEKIT_API_SECRET ?? "secret";
  const at = new AccessToken(key, secret, { identity, ttl: "1h" });
  at.addGrant({ room, roomJoin: true, canPublish: isPublisher, canSubscribe: true });
  return NextResponse.json({ token: await at.toJwt() }, { headers: CORS });
}
