// Reads only frames already processed by the Rust OCR pipeline. Telemetry
// travels on an authenticated side channel, separate from the video track.
import { decodePublisherFrame } from "./publisher-ipc.mjs";
import { createInterface } from "node:readline";
import WebSocket from "ws";
import { readNarration, playNarration } from "./local-audio.mjs";
import { openMicrophoneTrack } from "./live-microphone.mjs";
import { startRecorder } from "./replay-recorder.mjs";
import { makeWorkspaceSidecar } from "./workspace-sidecar.mjs";

const slug = process.env.VS_SLUG || "frostridge-live";
const api = (process.env.VS_WEB_API || "http://localhost:3000").replace(
  /\/$/,
  "",
);
const livekitUrl = process.env.VS_LIVEKIT_URL || "ws://localhost:7880";
const realtime = (process.env.VS_REALTIME_URL || "ws://localhost:8787").replace(
  /\/$/,
  "",
);
const publisher = process.env.VS_PUBLISHER_TOKEN || "dev-publisher-token";
const ingest = process.env.VS_INGEST_TOKEN || "dev-ingest-token";

async function start() {
  const response = await fetch(`${api}/api/token`, {
    method: "POST",
    signal: AbortSignal.timeout(6000),
    headers: {
      "content-type": "application/json",
      "x-publisher-token": publisher,
    },
    body: JSON.stringify({ room: slug, role: "publisher" }),
  });
  if (!response.ok)
    throw new Error(`Video token request: HTTP ${response.status}`);
  const { token } = await response.json();
  const lk = await import("@livekit/rtc-node");
  const room = new lk.Room();
  await room.connect(livekitUrl, token);

  let socket;
  let ingestReady = false;
  let source;
  let width;
  let height;
  let stopSidecar;
  let recorder;
  let narration;
  let microphone;
  let micGeneration = 0;
  let micUntil = 0;
  let lastSafe = -Infinity;
  let captureState;
  let sentStateAt = -Infinity;
  let lastFrameAt = performance.now();
  let captureWatchdog;
  const safeAudio = () => !failing && performance.now() - lastSafe < 2000;
  async function endAudio() {
    const current = narration;
    narration = undefined;
    const mic = microphone;
    microphone = undefined;
    micGeneration++;
    micUntil = 0;
    await Promise.all([
      current?.stop().catch(() => {}),
      mic?.stop().catch(() => {}),
    ]);
  }

  let openingMic = false;
  async function armMic() {
    if (
      openingMic ||
      !micUntil ||
      performance.now() > micUntil ||
      !safeAudio() ||
      microphone?.active ||
      narration?.active
    )
      return;
    micUntil = 0;
    openingMic = true;
    const generation = ++micGeneration;
    try {
      microphone = await openMicrophoneTrack(
        lk,
        room,
        () => safeAudio() && generation === micGeneration,
        () => console.log("MIC inactive"),
      );
      if (microphone) console.log("MIC active");
    } catch {
      console.log("MIC failed");
    } finally {
      openingMic = false;
    }
  }
  let finalizing = false;
  async function finishRecording(report = false, discard = !report) {
    const current = recorder;
    if (!current || finalizing) return;
    recorder = undefined;
    finalizing = true;
    if (report) console.log("RECORDING finalizing");
    const exported = await current.stop({ discard }).catch(() => null);
    if (report) console.log(`RECORDING ${exported ? "saved" : "failed"}`);
    finalizing = false;
  }
  let generation = 0;
  let sidecarStarting = false;
  let failing = false;
  const input = createInterface({ input: process.stdin });
  let teardown;
  function failClosed() {
    if (failing) return;
    failing = true;
    clearInterval(captureWatchdog);
    generation++;
    stopSidecar?.();
    process.stdin.pause();
    input.close();
    console.log("CAPTURE halted");
    // Give the RTC server a clean leave immediately; a hard process exit
    // alone can leave its last decoded video frame in viewers until timeout.
    room.off(lk.RoomEvent.Disconnected, failClosed);
    socket?.close();
    const fallback = setTimeout(() => process.exit(1), 3000);
    teardown = Promise.allSettled([
      room.disconnect(),
      endAudio(),
      finishRecording(false, true),
    ]).finally(() => {
      clearTimeout(fallback);
      process.exit(1);
    });
  }
  captureWatchdog = setInterval(() => {
    if (ingestReady && performance.now() - lastFrameAt > 6500) failClosed();
  }, 250);
  captureWatchdog.unref();
  room.on(lk.RoomEvent.Disconnected, failClosed);
  // Used for native panic/normal stop. The most recent recording frames are
  // still in RAM, never in the encoder. Discard before logging or disconnecting.
  process.once("SIGTERM", failClosed);
  function forward(channel, payload) {
    recorder?.event(channel, payload);
    if (
      ingestReady &&
      socket.readyState === WebSocket.OPEN &&
      socket.bufferedAmount < 65536
    )
      socket.send(JSON.stringify({ channel, payload }));
  }
  for await (const line of input) {
    if (failing) break;
    let msg;
    try {
      msg = JSON.parse(line);
    } catch {
      failClosed();
      break;
    }
    if (!msg || typeof msg !== "object" || Array.isArray(msg)) {
      failClosed();
      break;
    }
    if (msg.stop) {
      failClosed();
      break;
    }
    if (!("png" in msg)) {
      if (msg.channel === "microphone_start") {
        if (
          ingestReady &&
          !narration?.active &&
          !microphone?.active &&
          !openingMic
        ) {
          micUntil = performance.now() + 8000;
          void armMic();
        }
      } else if (msg.channel === "microphone_pcm") {
        microphone?.push(msg.payload);
      } else if (msg.channel === "microphone_stop") {
        void endAudio();
      } else if (msg.channel === "audio_start") {
        if (
          ingestReady &&
          safeAudio() &&
          !narration?.active &&
          !microphone?.active &&
          !openingMic
        ) {
          try {
            const clip = await readNarration(msg.payload?.path);
            if (safeAudio()) {
              narration = await playNarration(lk, room, clip, safeAudio);
              console.log("AUDIO active");
            }
          } catch {
            console.log("AUDIO failed");
          }
        }
      } else if (msg.channel === "audio_stop") {
        void endAudio();
      } else if (msg.channel === "recording_start") {
        if (ingestReady && !recorder && !finalizing) {
          try {
            const pending = await startRecorder(msg.payload?.directory);
            if (failing) await pending.stop({ discard: true });
            else {
              recorder = pending;
              console.log("RECORDING active");
            }
          } catch {
            console.log("RECORDING failed");
          }
        }
      } else if (msg.channel === "recording_stop") {
        void finishRecording(true);
      } else if (msg.channel === "workspace_stop") {
        generation++;
        stopSidecar?.();
        stopSidecar = undefined;
        sidecarStarting = false;
        console.log("SIDECAR off");
      } else if (
        msg.channel === "workspace_start" &&
        ingestReady &&
        !stopSidecar &&
        !sidecarStarting
      ) {
        const current = ++generation;
        sidecarStarting = true;
        console.log("SIDECAR starting");
        void makeWorkspaceSidecar(
          msg.payload?.root,
          msg.payload?.paths,
          msg.payload?.events ? "vibestream-events.jsonl" : null,
          (channel, payload) => {
            if (generation === current) forward(channel, payload);
          },
        )
          .then((stop) => {
            if (current !== generation) {
              stop();
              return;
            }
            stopSidecar = stop;
            sidecarStarting = false;
            console.log("SIDECAR active");
          })
          .catch(() => {
            if (current === generation) {
              sidecarStarting = false;
              console.log("SIDECAR rejected");
            }
          });
      } else if (!["workspace_start", "workspace_stop"].includes(msg.channel))
        forward(msg.channel, msg.payload);
      continue;
    }
    let frame;
    try {
      frame = decodePublisherFrame(msg);
    } catch {
      failClosed();
      break;
    }
    const { encoded, png } = frame;
    lastFrameAt = performance.now();
    if (msg.privateCard === false) {
      lastSafe = performance.now();
      void armMic();
    } else {
      lastSafe = -Infinity;
      // The initial user-requested countdown may wait for refocus, but an
      // already published or currently opening track must never auto-resume.
      if (narration?.active || microphone?.active || openingMic)
        void endAudio();
    }
    if (!source) {
      width = png.width;
      height = png.height;
      const candidate = new lk.VideoSource(width, height);
      const track = lk.LocalVideoTrack.createVideoTrack("screen", candidate);
      await room.localParticipant.publishTrack(
        track,
        lk.TrackPublishOptions.fromJson({ source: "SOURCE_SCREENSHARE" }),
      );
      if (failing) break;
      source = candidate;
      // Telemetry is part of going live. Avoid claiming that viewer events
      // work if the side channel isn't configured or hasn't authenticated.
      socket = new WebSocket(`${realtime}/ingest/${slug}`, {
        headers: { authorization: `Bearer ${ingest}` },
        handshakeTimeout: 5000,
      });
      socket.on("message", (raw) => {
        try {
          const message = JSON.parse(String(raw));
          if (
            message.channel === "suggestions" &&
            Array.isArray(message.entries)
          ) {
            console.log(
              `SUGGESTIONS ${JSON.stringify(message.entries.slice(0, 30))}`,
            );
          }
        } catch {
          /* Never use malformed room messages. */
        }
      });
      await new Promise((resolve, reject) => {
        const timeout = setTimeout(
          () => reject(new Error("Telemetry handshake timed out")),
          5000,
        );
        socket.on("message", (data) => {
          if (JSON.parse(String(data)).channel === "ready") {
            clearTimeout(timeout);
            resolve();
          }
        });
        socket.on("error", reject);
        socket.on("close", () => {
          clearTimeout(timeout);
          reject(new Error("Telemetry connection closed"));
          if (ingestReady) failClosed();
        });
      });
      if (failing) break;
      ingestReady = true;
      lastFrameAt = performance.now();
    }
    const pixels = fitFrame(png, width, height);
    source.captureFrame(
      new lk.VideoFrame(pixels, width, height, lk.VideoBufferType.RGBA),
    );
    const nextState =
      msg.privateCard === true
        ? "private"
        : msg.privateCard === false
          ? "scanning"
          : null;
    if (
      nextState &&
      (captureState !== nextState || performance.now() - sentStateAt > 1800) &&
      ingestReady &&
      !failing
    ) {
      captureState = nextState;
      sentStateAt = performance.now();
      forward("capture_state", nextState);
    }
    if (!failing) recorder?.frame(encoded);
    if (!start.ready) {
      start.ready = true;
      console.log("VIDEO_READY");
    }
  }
  if (teardown) return await teardown;
  clearInterval(captureWatchdog);
  generation++;
  stopSidecar?.();
  if (!failing) await finishRecording();
  await endAudio();
  room.off(lk.RoomEvent.Disconnected, failClosed);
  socket?.close();
  await room.disconnect();
}

function fitFrame(png, width, height) {
  if (png.width === width && png.height === height) return png.data;
  // The selected window can resize while live. Letterbox already-scanned
  // pixels to keep the video track dimensions steady.
  const pixels = Buffer.alloc(width * height * 4);
  for (let i = 3; i < pixels.length; i += 4) pixels[i] = 255;
  const scale = Math.min(width / png.width, height / png.height);
  const drawnWidth = Math.max(1, Math.floor(png.width * scale));
  const drawnHeight = Math.max(1, Math.floor(png.height * scale));
  const left = Math.floor((width - drawnWidth) / 2);
  const top = Math.floor((height - drawnHeight) / 2);
  for (let y = 0; y < drawnHeight; y++) {
    for (let x = 0; x < drawnWidth; x++) {
      const src =
        (Math.floor(y / scale) * png.width + Math.floor(x / scale)) * 4;
      const dst = ((y + top) * width + left + x) * 4;
      png.data.copy(pixels, dst, src, src + 4);
    }
  }
  return pixels;
}

start().catch(() => {
  // Do not log raw IPC messages, pixels, URLs containing credentials, or tokens.
  console.error(
    "[publish-helper] Video or telemetry connection failed. Check the local services and configuration.",
  );
  process.exit(1);
});
