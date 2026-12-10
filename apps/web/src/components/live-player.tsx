"use client";

import { useEffect, useState } from "react";
import { LiveKitRoom, VideoConference } from "@livekit/components-react";
import "@livekit/components-styles";
import { ShieldBadge } from "./shield-badge";

/**
 * LiveKit WebRTC player. Fetches a viewer token from /api/token and joins
 * the stream's room with sub-second latency. When LiveKit is not configured
 * (local dev without docker compose) it renders the offline state instead.
 */
export function LivePlayer({ slug, shieldActive }: { slug: string; shieldActive: boolean }) {
  const [token, setToken] = useState<string | null>(null);
  const [unavailable, setUnavailable] = useState(false);
  const serverUrl = process.env.NEXT_PUBLIC_LIVEKIT_URL ?? "ws://localhost:7880"; // dev default; env wins

  useEffect(() => {
    let cancelled = false;
    fetch("/api/token", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ room: slug, identity: `viewer-${Math.random().toString(36).slice(2, 10)}` }),
    })
      .then(async (r) => {
        if (!r.ok) throw new Error(String(r.status));
        return r.json();
      })
      .then((d) => !cancelled && setToken(d.token))
      .catch(() => !cancelled && setUnavailable(true));
    return () => {
      cancelled = true;
    };
  }, [slug]);

  return (
    <div className="relative aspect-video w-full overflow-hidden rounded-lg border border-edge bg-black">
      <div className="absolute left-3 top-3 z-10">
        <ShieldBadge active={shieldActive && !unavailable} />
      </div>
      {token && serverUrl && !unavailable ? (
        <LiveKitRoom token={token} serverUrl={serverUrl} connect audio={false} video={false} data-lk-theme="default" className="h-full w-full">
          <VideoConference />
        </LiveKitRoom>
      ) : (
        <div className="flex h-full w-full flex-col items-center justify-center gap-2 text-zinc-500">
          <p className="text-sm">
            {unavailable ? "Stream offline - LiveKit is not running (start it with docker compose up)." : "Connecting..."}
          </p>
          <p className="font-mono text-xs text-zinc-600">demo preview - no live media</p>
        </div>
      )}
    </div>
  );
}
