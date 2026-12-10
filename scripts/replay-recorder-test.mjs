import assert from "node:assert/strict";
import { mkdtemp, readFile, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execFileSync } from "node:child_process";
import { startRecorder } from "../apps/desktop-companion/src-tauri/replay-recorder.mjs";
const root = await mkdtemp(join(tmpdir(), "vibestream-replay-fixture-"));
try {
  const { stdout } = await import("node:process");
  const frame = await readFile(
    process.env.VS_TEST_MASKED_OUTPUT ?? "/tmp/vibestream-masked.png",
  );
  const camera = await startRecorder(root);
  const fake = "sk-" + "TestFixture".repeat(4);
  camera.event("prompt", { text: "not before recording" });
  camera.frame(frame, 1000);
  camera.frame(frame, 2200);
  camera.event("prompt", { text: `Synthetic ${fake}` });
  camera.frame(frame, 3400);
  const result = await camera.stop();
  assert.ok(result);
  const names = await readdir(result);
  assert.deepEqual(names.sort(), ["chapters.json", "replay.mp4"]);
  const chapters = JSON.parse(
    await readFile(join(result, "chapters.json"), "utf8"),
  );
  assert.deepEqual(chapters, [
    {
      kind: "prompt_submitted",
      label: "Prompt: Synthetic [REDACTED]",
      offsetSeconds: 1,
    },
  ]);
  const decoded = execFileSync("ffmpeg", [
    "-loglevel",
    "error",
    "-i",
    join(result, "replay.mp4"),
    "-vframes",
    "1",
    "-f",
    "image2pipe",
    "-vcodec",
    "png",
    "-",
  ]);
  assert.ok(decoded.length > 1000);
  const interrupted = await startRecorder(root);
  interrupted.frame(frame, 1000);
  assert.equal(await interrupted.stop({ discard: true }), null);
  assert.equal((await readdir(root)).length, 1);
  await assert.rejects(() =>
    startRecorder(root, { encoder: join(root, "not-an-executable") }),
  );
  assert.equal((await readdir(root)).length, 1);
  stdout.write(
    "PASS: post-redaction PNGs produce a decodable local MP4 draft and scrubbed frame-aligned chapters; no pre-recording events\n",
  );
} finally {
  await rm(root, { recursive: true, force: true });
}
