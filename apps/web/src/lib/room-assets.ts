import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { realpath, stat } from "node:fs/promises";
import { isAbsolute, join } from "node:path";
import { createReadStream } from "node:fs";
import { reviewedReplay, slugPattern } from "@vibestream/rooms";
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
    const base = await realpath(/*turbopackIgnore: true*/ config.dir);
    const path = join(
      /*turbopackIgnore: true*/ base,
      slug,
      assets[kind].filename,
    );
    if ((await realpath(/*turbopackIgnore: true*/ path)) !== path) return null;
    const info = await stat(/*turbopackIgnore: true*/ path);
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
const replayHashes = new Map<
  string,
  { identity: string; value: Promise<string> }
>();
async function videoHash(path: string, info: Awaited<ReturnType<typeof stat>>) {
  const identity = [
    info.dev,
    info.ino,
    info.size,
    info.mtimeMs,
    info.ctimeMs,
  ].join(":");
  const existing = replayHashes.get(path);
  if (existing?.identity === identity) return existing.value;
  while (replayHashes.size >= 64)
    replayHashes.delete(replayHashes.keys().next().value!);
  const value = (async () => {
    const hash = createHash("sha256");
    for await (const block of createReadStream(/*turbopackIgnore: true*/ path))
      hash.update(block);
    return hash.digest("hex");
  })();
  replayHashes.set(path, { identity, value });
  try {
    return await value;
  } catch (error) {
    if (replayHashes.get(path)?.value === value) replayHashes.delete(path);
    throw error;
  }
}
export async function locateApproved(slug: string, kind: AssetKind) {
  const item = await locate(slug, kind);
  if (!item) return null;
  if (kind === "snapshot") return { ...item, chapters: [] as Chapter[] };
  try {
    const registered = await reviewedReplay(
      slug,
      await videoHash(item.path, item.info),
    );
    return registered
      ? {
          ...item,
          chapters: registered.map((c, i) => ({ ...c, id: `replay-${i}` })),
        }
      : null;
  } catch {
    return null;
  }
}
export async function listAssets(slug: string) {
  const [snapshot, replay] = await Promise.all([
    locateApproved(slug, "snapshot"),
    locateApproved(slug, "replay"),
  ]);
  return {
    snapshot: !!snapshot,
    replay: !!replay,
    chapters: replay?.chapters ?? [],
  };
}
function sign(data: string, key: string) {
  return createHmac("sha256", key).update(data).digest("base64url");
}
export async function issueAsset(slug: string, kind: AssetKind) {
  const config = configuration();
  if (!config || !(await locateApproved(slug, kind))) return null;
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
