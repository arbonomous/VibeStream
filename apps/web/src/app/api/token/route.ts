import { randomUUID, timingSafeEqual } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { canJoin } from "@vibestream/rooms";
import { AccessToken, TrackSource } from "livekit-server-sdk";

const headers = { "cache-control": "no-store" };
const error = (message: string, status: number) =>
  NextResponse.json({ error: message }, { status, headers });

export async function POST(req: NextRequest) {
  const key = process.env.LIVEKIT_API_KEY;
  const secret = process.env.LIVEKIT_API_SECRET;
  const publisherToken = process.env.PUBLISHER_TOKEN;
  const local = process.env.VS_LOCAL_DEV === "1";
  if (
    !local &&
    (!key ||
      !secret ||
      secret.length < 32 ||
      !publisherToken ||
      publisherToken.length < 24)
  ) {
    return error("Video server is not configured", 503);
  }
  let room, role, code;
  try {
    ({ room, role, code } = await req.json());
  } catch {
    return error("Invalid request", 400);
  }
  if (
    typeof room !== "string" ||
    !/^[a-z0-9][a-z0-9-]{0,63}$/.test(room) ||
    (role !== undefined && role !== "viewer" && role !== "publisher")
  )
    return error("Invalid room or role", 400);
  const publishing = role === "publisher";
  if (publishing) {
    const expected = Buffer.from(publisherToken ?? "dev-publisher-token");
    const token = Buffer.from(req.headers.get("x-publisher-token") ?? "");
    if (expected.length !== token.length || !timingSafeEqual(expected, token))
      return error("Publisher not authorized", 401);
  }
  try {
    if (!(await canJoin(room, code, local, publishing)))
      return error("Room access required", 403);
  } catch {
    return error("Room access temporarily unavailable", 503);
  }
  const access = new AccessToken(
    key ?? "devkey",
    secret ?? "vibestream-local-dev-only-not-for-exposure",
    {
      identity: publishing ? "broadcaster" : `viewer-${randomUUID()}`,
      ttl: "10m",
    },
  );
  access.addGrant({
    room,
    roomJoin: true,
    canPublish: publishing,
    canPublishData: false,
    canSubscribe: !publishing,
    ...(publishing
      ? {
          canPublishSources: [
            TrackSource.SCREEN_SHARE,
            TrackSource.SCREEN_SHARE_AUDIO,
          ],
        }
      : {}),
  });
  return NextResponse.json({ token: await access.toJwt() }, { headers });
}
