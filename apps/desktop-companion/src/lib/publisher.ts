import { LocalVideoTrack, Room, Track } from "livekit-client";

/**
 * Phase 4 wiring: publish the (already redacted) capture track to LiveKit
 * and stream telemetry to apps/realtime. Runs inside the Tauri webview using
 * the JS SDK; the Rust pipeline hands off frames via a canvas captureStream
 * so every pixel it contains has already been through the redactor.
 */
export interface PublisherHandle {
  stop: () => Promise<void>;
}

export async function goLive(opts: {
  slug: string;
  canvas: HTMLCanvasElement;
  onTelemetry: (send: (channel: string, payload: unknown) => void) => void;
}): Promise<PublisherHandle> {
  // Dev defaults match .env.example / livekit.yaml; env vars win when set.
  const api = (import.meta.env.VITE_WEB_API as string) ?? "http://localhost:3000";
  const livekitUrl = (import.meta.env.VITE_LIVEKIT_URL as string) ?? "ws://localhost:7880";
  const realtimeUrl = (import.meta.env.VITE_REALTIME_URL as string) ?? "ws://localhost:8787";
  const publisherToken = (import.meta.env.VITE_PUBLISHER_TOKEN as string) ?? "dev-publisher-token";

  // 1. Publisher-scoped LiveKit token from apps/web.
  const tokenRes = await fetch(`${api}/api/token`, {
    method: "POST",
    headers: { "content-type": "application/json", "x-publisher-token": publisherToken },
    body: JSON.stringify({ room: opts.slug, identity: "broadcaster", role: "publisher" }),
  });
  if (!tokenRes.ok) throw new Error(`token: ${tokenRes.status}`);
  const { token } = await tokenRes.json();

  // 2. Publish the redacted canvas stream.
  const room = new Room();
  await room.connect(livekitUrl, token);
  const stream = opts.canvas.captureStream(5); // redacted frames arrive ~0.5-1 fps
  const track = new LocalVideoTrack(stream.getVideoTracks()[0]!);
  await room.localParticipant.publishTrack(track, { source: Track.Source.ScreenShare });

  // 3. Telemetry sidecar: scrubbed prompts/diffs/status to apps/realtime.
  const ingestToken = publisherToken; // dev default; real deployments use a distinct INGEST_TOKEN
  const ws = new WebSocket(`${realtimeUrl}/ingest/${opts.slug}?token=${encodeURIComponent(ingestToken)}`);
  ws.onopen = () =>
    opts.onTelemetry((channel, payload) => {
      if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ channel, payload }));
    });

  return {
    stop: async () => {
      ws.close();
      room.disconnect();
      stream.getTracks().forEach((t) => t.stop());
    },
  };
}
