import { createHmac, timingSafeEqual } from "node:crypto";
import { readFile, realpath, stat } from "node:fs/promises";
import { isAbsolute, join } from "node:path";
import { slugPattern } from "@vibestream/rooms";
import { scrubText } from "@vibestream/redaction-core";
import type { Chapter } from "./types";

const assets = {
  snapshot: {
    filename: "snapshot.zip",
    contentType: "application/zip",
    max: 10 * 1024 ** 2,
  },
  replay: { filename: "replay.mp4", contentType: "video/mp4", max: 1024 ** 3 },
} as const;
export type AssetKind = keyof typeof assets;
export function isAssetKind(value: unknown): value is AssetKind {
  return value === "snapshot" || value === "replay";
}
function configuration() {
  const dir = process.env.VS_ASSET_DIRECTORY;
  const key = process.env.VS_ASSET_SIGNING_KEY;
  return dir &&
    isAbsolute(dir) &&
    key &&
    key.length >= 32 &&
    process.env.DATABASE_URL
    ? { dir, key }
    : null;
}
export async function locate(slug: string, kind: AssetKind) {
  const config = configuration();
  if (!config || !slugPattern.test(slug)) return null;
  try {
    const base = await realpath(config.dir);
    const path = join(base, slug, assets[kind].filename);
    if ((await realpath(path)) !== path) return null;
    const info = await stat(path);
    if (
      !info.isFile() ||
      info.nlink !== 1 ||
      !info.size ||
      info.size > assets[kind].max
    )
      return null;
    return { path, info, ...assets[kind] };
  } catch {
    return null;
  }
}
export async function listAssets(slug: string) {
  const [snapshot, replay] = await Promise.all([
    locate(slug, "snapshot"),
    locate(slug, "replay"),
  ]);
  let chapters: Chapter[] = [];
  if (replay) {
    try {
      const sidecar = join(replay.path, "..", "chapters.json");
      if (
        (await realpath(sidecar)) === sidecar &&
        (await stat(sidecar)).size <= 20000
      ) {
        const input: unknown = JSON.parse(await readFile(sidecar, "utf8"));
        if (Array.isArray(input))
          chapters = input
            .slice(0, 50)
            .flatMap((value, i) => {
              if (
                !value ||
                typeof value.label !== "string" ||
                typeof value.offsetSeconds !== "number" ||
                !Number.isFinite(value.offsetSeconds) ||
                value.offsetSeconds < 0 ||
                value.offsetSeconds > 86400 ||
                !["prompt_submitted", "build_succeeded"].includes(value.kind)
              )
                return [];
              return [
                {
                  id: `replay-${i}`,
                  kind: value.kind,
                  label: scrubText(value.label).text.trim().slice(0, 90),
                  offsetSeconds: Math.floor(value.offsetSeconds),
                },
              ];
            })
            .sort((a, b) => a.offsetSeconds - b.offsetSeconds);
      }
    } catch {
      /* no approved chapter data */
    }
  }
  return { snapshot: !!snapshot, replay: !!replay, chapters };
}
function sign(data: string, key: string) {
  return createHmac("sha256", key).update(data).digest("base64url");
}
export async function issueAsset(slug: string, kind: AssetKind) {
  const config = configuration();
  if (!config || !(await locate(slug, kind))) return null;
  const expires = Date.now() + (kind === "snapshot" ? 60_000 : 30 * 60_000);
  const data = `${slug}.${kind}.${expires}`;
  return `/api/room-assets/${data}.${sign(data, config.key)}`;
}
export function readAssetTicket(ticket: string) {
  const config = configuration();
  if (!config) return null;
  const [slug, kind, expires, signature, ...rest] = ticket.split(".");
  if (
    !slug ||
    !slugPattern.test(slug) ||
    !isAssetKind(kind) ||
    !expires ||
    !/^\d{13}$/.test(expires) ||
    Number(expires) <= Date.now() ||
    !signature ||
    !/^[A-Za-z0-9_-]{43}$/.test(signature) ||
    rest.length
  )
    return null;
  const expected = sign(`${slug}.${kind}.${expires}`, config.key);
  if (!timingSafeEqual(Buffer.from(expected), Buffer.from(signature)))
    return null;
  return { slug, kind };
}
