// Local recording of the same already-scanned PNGs passed to the video helper.
// Output is a draft, never a file that the watch server can discover on its own.
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdir, mkdtemp, rename, rm, stat, writeFile } from "node:fs/promises";
import { isAbsolute, join } from "node:path";
import { recordingTail } from "./recording-tail.mjs";
import { scrubText } from "@vibestream/redaction-core";

export async function startRecorder(
  directory,
  { encoder = "ffmpeg", maxSeconds = 7200, tailMs = 30_000 } = {},
) {
  if (typeof directory !== "string" || !isAbsolute(directory))
    throw new Error("Choose a local recording folder");
  await mkdir(directory, { recursive: true, mode: 0o700 });
  const work = await mkdtemp(join(directory, "vibestream-draft-"));
  const part = join(work, "unfinalized.mp4");
  const child = spawn(
    encoder,
    [
      "-nostdin",
      "-v",
      "error",
      "-f",
      "image2pipe",
      "-framerate",
      "1",
      "-vcodec",
      "png",
      "-i",
      "pipe:0",
      "-vf",
      "scale=1280:720:force_original_aspect_ratio=decrease,pad=1280:720:(ow-iw)/2:(oh-ih)/2",
      "-an",
      "-c:v",
      "libx264",
      "-preset",
      "ultrafast",
      "-pix_fmt",
      "yuv420p",
      "-maxrate",
      "512k",
      "-bufsize",
      "1024k",
      "-movflags",
      "+faststart",
      part,
    ],
    { stdio: ["pipe", "ignore", "ignore"] },
  );
  const exited = new Promise((resolve) => {
    child.once("exit", (code) => resolve(code === 0));
    child.once("error", () => resolve(false));
  });
  child.stdin.on("error", () => {});
  try {
    await once(child, "spawn");
  } catch (error) {
    await rm(work, { recursive: true, force: true });
    throw error;
  }
  let closed = false;
  const tail = recordingTail(tailMs, 32, 32 * 1024 ** 2);
  let encoderFailed = false;
  function encode(png) {
    if (child.stdin.writableLength > 16 * 1024 ** 2 || !child.stdin.writable) {
      encoderFailed = true;
      return;
    }
    child.stdin.write(png);
  }
  let next = 0;
  const chapters = [];
  function frame(png, now = performance.now()) {
    if (
      closed ||
      tail.duration() >= maxSeconds ||
      child.exitCode !== null ||
      !child.stdin.writable ||
      child.stdin.writableLength > 8 * 1024 ** 2 ||
      now < next
    )
      return;
    if (!Buffer.isBuffer(png) || png.length < 8 || png.length > 8 * 1024 ** 2)
      return;
    next = now + 1000;
    tail.put(png, now, encode);
  }
  function event(channel, payload) {
    if (
      closed ||
      !tail.duration() ||
      chapters.length >= 50 ||
      !["prompt", "build_succeeded"].includes(channel)
    )
      return;
    // Chapter offsets follow frames actually written, not wall time, so
    // skipped capture intervals never jump past the recorded material.
    const text = channel === "prompt" ? payload?.text : payload?.label;
    const cleaned =
      typeof text === "string" ? scrubText(text).text.trim().slice(0, 72) : "";
    chapters.push({
      kind: channel === "prompt" ? "prompt_submitted" : "build_succeeded",
      label:
        channel === "prompt"
          ? `Prompt: ${cleaned || "Shared prompt"}`
          : cleaned || "Build passed",
      offsetSeconds: tail.duration() - 1,
    });
  }
  async function stop({ discard = false } = {}) {
    if (closed) return null;
    closed = true;
    if (discard) {
      tail.clear();
      child.kill("SIGKILL");
    } else tail.flush(encode);
    child.stdin.end();
    const deadline = setTimeout(() => child.kill("SIGKILL"), 15000);
    try {
      if (
        !(await exited) ||
        discard ||
        encoderFailed ||
        !tail.duration() ||
        !(await stat(part)).size
      ) {
        await rm(work, { recursive: true, force: true });
        return null;
      }
      await writeFile(
        join(work, "chapters.json"),
        JSON.stringify(chapters, null, 2) + "\n",
        { mode: 0o600, flag: "wx" },
      );
      await rename(part, join(work, "replay.mp4"));
      return work;
    } catch (error) {
      await rm(work, { recursive: true, force: true });
      throw error;
    } finally {
      clearTimeout(deadline);
    }
  }
  return { frame, event, stop };
}
