import { constants } from "node:fs";
import { open } from "node:fs/promises";
import { Readable } from "node:stream";
import { locateApproved, readAssetTicket } from "@/lib/room-assets";

const base = {
  "cache-control": "private, no-store",
  "referrer-policy": "no-referrer",
  "x-content-type-options": "nosniff",
};
export async function GET(
  request: Request,
  { params }: { params: Promise<{ ticket: string }> },
) {
  const verified = readAssetTicket((await params).ticket);
  if (!verified) return new Response(null, { status: 404, headers: base });
  const asset = await locateApproved(verified.slug, verified.kind);
  if (!asset) return new Response(null, { status: 404, headers: base });
  const file = await open(
    asset.path,
    constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK,
  ).catch(() => null);
  if (!file) return new Response(null, { status: 404, headers: base });
  const stat = await file.stat();
  if (
    stat.ino !== asset.info.ino ||
    stat.dev !== asset.info.dev ||
    stat.size !== asset.info.size ||
    stat.mtimeMs !== asset.info.mtimeMs ||
    stat.ctimeMs !== asset.info.ctimeMs
  ) {
    await file.close();
    return new Response(null, { status: 404, headers: base });
  }
  let start = 0,
    end = stat.size - 1;
  const range = request.headers.get("range");
  if (range) {
    const match = /^bytes=(\d*)-(\d*)$/.exec(range);
    if (!match || (!match[1] && !match[2])) {
      await file.close();
      return new Response(null, {
        status: 416,
        headers: { ...base, "content-range": `bytes */${stat.size}` },
      });
    }
    if (match[1]) {
      start = Number(match[1]);
      if (match[2]) end = Math.min(end, Number(match[2]));
    } else start = Math.max(0, stat.size - Number(match[2]));
    if (
      !Number.isSafeInteger(start) ||
      !Number.isSafeInteger(end) ||
      start < 0 ||
      end < start
    ) {
      await file.close();
      return new Response(null, {
        status: 416,
        headers: { ...base, "content-range": `bytes */${stat.size}` },
      });
    }
  }
  const body = Readable.toWeb(
    file.createReadStream({ start, end }),
  ) as ReadableStream<Uint8Array>;
  return new Response(body, {
    status: range ? 206 : 200,
    headers: {
      ...base,
      "content-type": asset.contentType,
      "accept-ranges": "bytes",
      "content-length": String(end - start + 1),
      ...(range
        ? { "content-range": `bytes ${start}-${end}/${stat.size}` }
        : {}),
      ...(verified.kind === "snapshot"
        ? {
            "content-disposition":
              'attachment; filename="vibestream-snapshot.zip"',
          }
        : {}),
    },
  });
}
