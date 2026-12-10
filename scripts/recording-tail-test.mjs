import assert from "node:assert/strict";
import { recordingTail } from "../apps/desktop-companion/src-tauri/recording-tail.mjs";
const tail = recordingTail(30_000, 32, 32 * 1024 ** 2);
const packets = [];
const output = (p) => packets.push(p.toString());
tail.put(Buffer.from("older"), 1, output);
tail.put(Buffer.from("recent"), 29_901, output);
assert.deepEqual(packets, []);
tail.put(Buffer.from("latest"), 30_001, output);
assert.deepEqual(packets, ["older"]);
tail.clear();
tail.flush(output);
assert.deepEqual(packets, ["older"]);
const save = recordingTail(30_000, 32, 10);
save.put(Buffer.from("approved"), 0, output);
assert.equal(save.put(Buffer.from("too big"), 1000, output), null);
save.flush(output);
assert.deepEqual(packets, ["older", "approved"]);
console.log(
  "PASS: the recorder's trailing 30 seconds stay off encoder stdin until an explicit save; cancellation discards the tail",
);
