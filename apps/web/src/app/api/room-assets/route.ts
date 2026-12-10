import { NextRequest, NextResponse } from "next/server";
import { canJoin, slugPattern } from "@vibestream/rooms";
import { isAssetKind, issueAsset, listAssets } from "@/lib/room-assets";

const headers = {
  "cache-control": "private, no-store",
  "referrer-policy": "no-referrer",
};
export async function POST(request: NextRequest) {
  try {
    const { room, code, kind } = await request.json();
    if (typeof room !== "string" || !slugPattern.test(room))
      return NextResponse.json(
        { error: "Invalid room" },
        { status: 400, headers },
      );
    if (!(await canJoin(room, code, false, false, true)))
      return NextResponse.json(
        { error: "Room access required" },
        { status: 403, headers },
      );
    if (kind === undefined)
      return NextResponse.json(await listAssets(room), { headers });
    if (!isAssetKind(kind))
      return NextResponse.json(
        { error: "Unknown asset" },
        { status: 400, headers },
      );
    const url = await issueAsset(room, kind);
    return url
      ? NextResponse.json({ url }, { headers })
      : NextResponse.json(
          { error: "Asset unavailable" },
          { status: 404, headers },
        );
  } catch {
    return NextResponse.json(
      { error: "Assets unavailable" },
      { status: 503, headers },
    );
  }
}
