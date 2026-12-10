"use client";

import { useEffect, useState } from "react";
import {
  LiveKitRoom,
  RoomAudioRenderer,
  StartAudio,
  useTracks,
  VideoTrack,
} from "@livekit/components-react";
import { Track } from "livekit-client";
import "@livekit/components-styles";

export function LivePlayer({ slug, code }: { slug: string; code?: string }) {
  const [token, setToken] = useState<string>();
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const serverUrl =
    process.env.NEXT_PUBLIC_LIVEKIT_URL ?? "ws://localhost:7880";
  useEffect(() => {
    const controller = new AbortController();
    fetch("/api/token", {
      method: "POST",
      signal: controller.signal,
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ room: slug, code }),
    })
      .then(async (response) => {
        if (!response.ok) throw new Error("token unavailable");
        const data = await response.json();
        if (!controller.signal.aborted) setToken(data.token);
      })
      .catch(() => {
        if (!controller.signal.aborted) setFailed(true);
      });
    return () => controller.abort();
  }, [slug, code, attempt]);
  return (
    <div className="aspect-video w-full overflow-hidden rounded-lg border border-edge bg-black">
      {failed ? (
        <div className="grid h-full content-center justify-items-center gap-3 text-sm text-zinc-400">
          <p>Video connection unavailable.</p>
          <button
            className="rounded border border-edge px-3 py-1 text-zinc-200"
            onClick={() => {
              setToken(undefined);
              setFailed(false);
              setAttempt((n) => n + 1);
            }}
          >
            Reconnect
          </button>
        </div>
      ) : token ? (
        <LiveKitRoom
          token={token}
          serverUrl={serverUrl}
          connect
          audio={false}
          video={false}
          onError={() => setFailed(true)}
          onDisconnected={() => setFailed(true)}
          data-lk-theme="default"
          className="h-full w-full"
        >
          <RoomAudioRenderer />
          <Screen />
        </LiveKitRoom>
      ) : (
        <p className="grid h-full place-items-center text-sm text-zinc-400">
          Connecting to video…
        </p>
      )}
    </div>
  );
}

function Screen() {
  const [screen] = useTracks([Track.Source.ScreenShare], {
    onlySubscribed: true,
  });
  return screen ? (
    <div className="relative h-full w-full">
      <VideoTrack trackRef={screen} className="h-full w-full object-contain" />
      <StartAudio
        label="Enable broadcast audio"
        className="absolute bottom-3 right-3 rounded bg-zinc-900 px-3 py-2 text-sm text-white"
      />
      <span className="absolute left-3 top-3 rounded bg-red-950 px-2 py-1 text-xs font-semibold text-red-100">
        LIVE
      </span>
    </div>
  ) : (
    <p className="grid h-full place-items-center text-sm text-zinc-400">
      Waiting for the broadcaster
    </p>
  );
}
