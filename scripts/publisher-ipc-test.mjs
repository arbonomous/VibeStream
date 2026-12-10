import assert from "node:assert/strict";
import { PNG } from "pngjs";
import { decodePublisherFrame } from "../apps/desktop-companion/src-tauri/publisher-ipc.mjs";
const file = PNG.sync.write(new PNG({ width: 9, height: 8 }));
const valid = { png: file.toString("base64"), privateCard: false };
assert.equal(decodePublisherFrame(valid).png.width, 9);
assert.throws(() => decodePublisherFrame({ png: valid.png }));
assert.throws(() => decodePublisherFrame({ ...valid, png: "bm90LXBuZw==" }));
assert.throws(() =>
  decodePublisherFrame({ ...valid, png: valid.png.slice(0, 64) }),
);
file.writeUInt32BE(999_999, 16);
assert.throws(
  () => decodePublisherFrame({ ...valid, png: file.toString("base64") }),
  /frame size/,
);
console.log(
  "PASS: publisher requires privacy state and validates file type, format, and bounded dimensions before decoding",
);
