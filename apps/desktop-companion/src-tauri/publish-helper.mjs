// VibeStream native publish helper (fallback for WKWebView WebRTC limits).
// Spawned by the Rust side on Go Live. Reads redacted frames as JSON lines
// on stdin: {"png": "<base64>", "width": N, "height": N}. Frames arrive
// ALREADY redacted by the Rust OCR pipeline; this helper never sees raw
// pixels and publishes them to LiveKit via @livekit/rtc-node.
import { PNG } from "pngjs";
import readline from "node:readline";

const slug = process.env.VS_SLUG || "frostridge-live";
const api = process.env.VS_WEB_API || "http://localhost:3000";
const livekitUrl = process.env.VS_LIVEKIT_URL || "ws://localhost:7880";
const publisherToken = process.env.VS_PUBLISHER_TOKEN || "dev-publisher-token";

function fail(msg) {
  console.error(`[publish-helper] FATAL ${msg}`);
  process.exit(1);
}

const res = await fetch(`${api}/api/token`, {
  method: "POST",
  headers: { "content-type": "application/json", "x-publisher-token": publisherToken },
  body: JSON.stringify({ room: slug, identity: "broadcaster-native", role: "publisher" }),
}).catch((e) => fail(`token fetch: ${e?.cause?.code ?? e?.message ?? e} (is the web app running at ${api}?)`));
if (!res.ok) fail(`token fetch: HTTP ${res.status}`);
const { token } = await res.json().catch(() => fail("token fetch: bad JSON"));

const lk = await import("@livekit/rtc-node");
const room = new lk.Room();
await room.connect(livekitUrl, token).catch((e) => fail(`room connect: ${e?.message ?? e}`));
console.log(`[publish-helper] connected to room ${slug}`);

let source = null;
let track = null;
let fw = 0;
let fh = 0;

readline.createInterface({ input: process.stdin }).on("line", (line) => {
  (async () => {
    const msg = JSON.parse(line);
    const png = PNG.sync.read(Buffer.from(msg.png, "base64"));
    if (!source) {
      fw = png.width;
      fh = png.height;
      source = new lk.VideoSource(fw, fh);
      track = lk.LocalVideoTrack.createVideoTrack("screen", source);
      // NOTE: constructor partial-init silently drops enum fields in this
      // rtc-ffi-bindings version; fromJson is the reliable path.
      const opts = lk.TrackPublishOptions.fromJson({ source: 'SOURCE_SCREENSHARE' });
      await room.localParticipant.publishTrack(track, opts);
      console.log(`[publish-helper] publishing ${fw}x${fh} screenshare track`);
    }
    if (png.data.length !== png.width * png.height * 4) return;
    let data = png.data;
    if (png.width !== fw || png.height !== fh) {
      // Window switched to a different size: letterbox (nearest-neighbour) into the
      // fixed-size published track instead of dropping every frame.
      const scale = Math.min(fw / png.width, fh / png.height);
      const nw = Math.max(1, Math.floor(png.width * scale));
      const nh = Math.max(1, Math.floor(png.height * scale));
      const ox = Math.floor((fw - nw) / 2);
      const oy = Math.floor((fh - nh) / 2);
      const out = Buffer.alloc(fw * fh * 4);
      for (let i = 3; i < out.length; i += 4) out[i] = 255; // opaque black
      for (let y = 0; y < nh; y++) {
        const sy = Math.min(png.height - 1, Math.floor(y / scale));
        for (let x = 0; x < nw; x++) {
          const sx = Math.min(png.width - 1, Math.floor(x / scale));
          png.data.copy(out, ((y + oy) * fw + (x + ox)) * 4, (sy * png.width + sx) * 4, (sy * png.width + sx) * 4 + 4);
        }
      }
      data = out;
    }
    source.captureFrame(new lk.VideoFrame(data, fw, fh, lk.VideoBufferType.RGBA));
  })().catch((e) => console.error(`[publish-helper] frame error: ${e?.message ?? e}`));
});

process.on("SIGTERM", () => process.exit(0));
process.on("SIGINT", () => process.exit(0));
