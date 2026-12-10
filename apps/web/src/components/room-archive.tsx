"use client";

import { useEffect, useRef, useState } from "react";
import type { Chapter } from "@/lib/types";

export function RoomArchive({ slug, code }: { slug: string; code: string }) {
  const [assets, setAssets] = useState<{
    snapshot: boolean;
    replay: boolean;
    chapters: Chapter[];
  }>();
  const [video, setVideo] = useState<string>();
  const [notice, setNotice] = useState("");
  const player = useRef<HTMLVideoElement>(null);
  async function query(kind?: string, signal?: AbortSignal) {
    const response = await fetch("/api/room-assets", {
      method: "POST",
      signal,
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ room: slug, code, kind }),
    });
    if (!response.ok) throw new Error("Asset unavailable");
    return response.json();
  }
  useEffect(() => {
    const request = new AbortController();
    query(undefined, request.signal)
      .then((data) => {
        if (!request.signal.aborted) setAssets(data);
      })
      .catch(() => {});
    return () => request.abort();
  }, [slug, code]); // The watch page remounts when its room changes.
  if (!assets?.snapshot && !assets?.replay) return null;
  async function open(kind: "snapshot" | "replay") {
    setNotice("");
    try {
      const { url } = await query(kind);
      if (typeof url !== "string" || !url.startsWith("/api/room-assets/"))
        throw new Error("Invalid asset URL");
      if (kind === "replay") setVideo(url);
      else {
        const link = document.createElement("a");
        link.href = url;
        link.download = "vibestream-snapshot.zip";
        link.referrerPolicy = "no-referrer";
        link.click();
      }
    } catch {
      setNotice("Couldn't open that file. It may have been removed.");
    }
  }
  return (
    <section
      className="grid gap-3 rounded-lg border border-edge bg-surface p-4"
      aria-label="Room archives"
    >
      <h2 className="text-sm font-semibold">From the broadcaster</h2>
      <div className="flex flex-wrap gap-2">
        {assets.snapshot && (
          <button
            className="rounded border border-edge px-3 py-2 text-xs text-shield"
            onClick={() => open("snapshot")}
          >
            Fork Sanitized Snapshot
          </button>
        )}
        {assets.replay && !video && (
          <button
            className="rounded border border-edge px-3 py-2 text-xs text-shield"
            onClick={() => open("replay")}
          >
            Open replay
          </button>
        )}
      </div>
      {notice && (
        <p role="alert" className="text-xs text-red-300">
          {notice}
        </p>
      )}
      {video && (
        <>
          <video
            ref={player}
            aria-label="Session replay"
            src={video}
            controls
            playsInline
            preload="metadata"
            className="aspect-video w-full rounded bg-black"
            onError={() => {
              setVideo(undefined);
              setNotice("Replay couldn't load. Reopen it for a fresh link.");
            }}
          />
          {!!assets.chapters.length && (
            <ol className="flex flex-wrap gap-2" aria-label="Replay chapters">
              {assets.chapters.map((chapter) => (
                <li key={chapter.id}>
                  <button
                    className="rounded border border-edge px-2 py-1 text-xs"
                    onClick={() => {
                      const element = player.current;
                      if (element && Number.isFinite(element.duration))
                        element.currentTime = Math.min(
                          chapter.offsetSeconds,
                          element.duration,
                        );
                    }}
                  >
                    <span className="mr-2 font-mono text-shield">
                      {Math.floor(chapter.offsetSeconds / 60)}:
                      {String(chapter.offsetSeconds % 60).padStart(2, "0")}
                    </span>
                    {chapter.label}
                  </button>
                </li>
              ))}
            </ol>
          )}
        </>
      )}
    </section>
  );
}
