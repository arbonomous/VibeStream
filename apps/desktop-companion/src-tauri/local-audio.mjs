// An opt-in, already-reviewed local WAV, never the microphone or system mix.
import { constants } from "node:fs";
import { lstat, open, realpath } from "node:fs/promises";
import { isAbsolute } from "node:path";
const rate = 48_000,
  samples = 960,
  bytes = 2 * samples,
  limit = 8 * 1024 ** 2;
export async function readNarration(path) {
  if (
    typeof path !== "string" ||
    !isAbsolute(path) ||
    !/\.wav$/i.test(path) ||
    (await realpath(path)) !== path
  )
    throw new Error("Choose a local WAV file");
  const named = await lstat(path);
  if (
    !named.isFile() ||
    named.nlink !== 1 ||
    named.size < 44 ||
    named.size > limit
  )
    throw new Error("Invalid WAV");
  const file = await open(
    path,
    constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK,
  );
  try {
    const stat = await file.stat();
    if (
      !stat.isFile() ||
      stat.nlink !== 1 ||
      stat.ino !== named.ino ||
      stat.dev !== named.dev ||
      stat.size !== named.size
    )
      throw new Error("WAV changed");
    const buffer = Buffer.alloc(stat.size);
    let length = 0;
    while (length < buffer.length) {
      const part = await file.read(
        buffer,
        length,
        buffer.length - length,
        length,
      );
      if (!part.bytesRead) throw new Error("Truncated WAV");
      length += part.bytesRead;
    }
    if (
      buffer.toString("ascii", 0, 4) !== "RIFF" ||
      buffer.toString("ascii", 8, 12) !== "WAVE" ||
      buffer.readUInt32LE(4) + 8 !== length
    )
      throw new Error("Invalid WAV container");
    let pcm, format;
    for (let at = 12; at + 8 <= length;) {
      const size = buffer.readUInt32LE(at + 4);
      const end = at + 8 + size;
      if (end > length) throw new Error("Invalid WAV section");
      const type = buffer.toString("ascii", at, at + 4);
      if (type === "fmt " && !format) format = buffer.subarray(at + 8, end);
      if (type === "data" && !pcm) pcm = buffer.subarray(at + 8, end);
      at = end + (size % 2);
    }
    if (
      !format ||
      format.length < 16 ||
      format.readUInt16LE(0) !== 1 ||
      format.readUInt16LE(2) !== 1 ||
      format.readUInt32LE(4) !== rate ||
      format.readUInt16LE(12) !== 2 ||
      format.readUInt16LE(14) !== 16 ||
      !pcm?.length ||
      pcm.length % 2
    )
      throw new Error("Use 48 kHz mono PCM16 WAV");
    return pcm;
  } finally {
    await file.close();
  }
}
export async function playNarration(lk, room, pcm, stillSafe) {
  const source = new lk.AudioSource(rate, 1, 60);
  const track = lk.LocalAudioTrack.createAudioTrack(
    "reviewed-narration",
    source,
  );
  let publication;
  let closed = false;
  let timer;
  let at = 0;
  let waiting = false;
  async function stop() {
    if (closed) return;
    closed = true;
    clearInterval(timer);
    source.clearQueue();
    if (publication?.sid)
      await room.localParticipant
        .unpublishTrack(publication.sid)
        .catch(() => {});
    await source.close();
  }
  try {
    publication = await room.localParticipant.publishTrack(
      track,
      lk.TrackPublishOptions.fromJson({ source: "SOURCE_SCREENSHARE_AUDIO" }),
    );
  } catch (error) {
    await stop();
    throw error;
  }
  timer = setInterval(() => {
    if (!stillSafe() || at >= pcm.length) {
      void stop().catch(() => {});
      return;
    }
    if (waiting) return;
    const frame = new Int16Array(samples);
    for (let i = 0; i < samples && at < pcm.length; i++, at += 2)
      frame[i] = pcm.readInt16LE(at);
    waiting = true;
    void source
      .captureFrame(new lk.AudioFrame(frame, rate, 1, samples))
      .catch(stop)
      .catch(() => {})
      .finally(() => {
        waiting = false;
      });
  }, 20);
  return {
    stop,
    get active() {
      return !closed;
    },
  };
}
