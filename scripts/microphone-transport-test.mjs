import assert from "node:assert/strict";
import { setTimeout as delay } from "node:timers/promises";
import { openMicrophoneTrack } from "../apps/desktop-companion/src-tauri/live-microphone.mjs";
let allowed = false;
const observed = {
  frames: [],
  closed: 0,
  clears: 0,
  published: 0,
  unpublished: 0,
  stopped: 0,
};
class AudioSource {
  constructor(rate, channels, queue) {
    assert.deepEqual([rate, channels, queue], [48000, 1, 60]);
  }
  async captureFrame(frame) {
    observed.frames.push(frame);
  }
  async close() {
    observed.closed++;
  }
  clearQueue() {
    observed.clears++;
  }
}
class AudioFrame {
  constructor(data, rate, channels, samples) {
    Object.assign(this, { data, rate, channels, samples });
  }
}
const lk = {
  AudioFrame,
  AudioSource,
  LocalAudioTrack: { createAudioTrack: () => ({}) },
  TrackPublishOptions: { fromJson: (x) => x },
};
const room = {
  localParticipant: {
    publishTrack: async (_, p) => {
      assert.equal(p.source, "SOURCE_SCREENSHARE_AUDIO");
      observed.published++;
      return { sid: "fixture" };
    },
    unpublishTrack: async (sid) => {
      assert.equal(sid, "fixture");
      observed.unpublished++;
    },
  },
};
const safe = () => allowed;
const stop = () => observed.stopped++;
assert.equal(await openMicrophoneTrack(lk, room, safe, stop), null);
assert.equal(observed.published, 0);
allowed = true;
const mic = await openMicrophoneTrack(lk, room, safe, stop);
const raw = Buffer.alloc(1920);
raw.writeInt16LE(-4321, 0);
raw.writeInt16LE(1234, 2);
mic.push("malformed");
mic.push("+".repeat(2559) + "=");
assert.equal(observed.frames.length, 0);
mic.push(raw.toString("base64"));
mic.push(raw.toString("base64"));
assert.equal(observed.frames.length, 1);
assert.deepEqual([...observed.frames[0].data.slice(0, 2)], [-4321, 1234]);
assert.equal(observed.frames[0].samples, 960);
allowed = false;
mic.push(raw.toString("base64"));
await delay(35);
assert.equal(mic.active, false);
await mic.stop();
assert.deepEqual(
  [observed.clears, observed.stopped, observed.unpublished, observed.closed],
  [1, 1, 1, 1],
);
allowed = true;
const expired = await openMicrophoneTrack(lk, room, safe, stop);
await delay(1150);
assert.equal(expired.active, false);
assert.equal(observed.frames.length, 1);
assert.equal(observed.unpublished, 2);
console.log(
  "PASS: validates exact PCM, suppresses excess packets, clears the native audio queue on privacy, and closes idle inputs",
);
