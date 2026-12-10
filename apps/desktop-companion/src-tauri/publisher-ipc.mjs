import { PNG } from "pngjs";
const maxBytes = 12 * 1024 ** 2;
const maxDimension = 2560;
const magic = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
export function decodePublisherFrame(msg) {
  if (
    !msg ||
    typeof msg.privateCard !== "boolean" ||
    typeof msg.png !== "string" ||
    !msg.png ||
    msg.png.length > maxBytes ||
    msg.png.length % 4 ||
    !/^[A-Za-z0-9+/]+={0,2}$/.test(msg.png)
  )
    throw new Error("Invalid publisher frame");
  const buffer = Buffer.from(msg.png, "base64");
  if (
    buffer.length < 33 ||
    !buffer.subarray(0, 8).equals(magic) ||
    buffer.toString("ascii", 12, 16) !== "IHDR"
  )
    throw new Error("Invalid frame format");
  const w = buffer.readUInt32BE(16),
    h = buffer.readUInt32BE(20);
  if (!w || !h || w > maxDimension || h > maxDimension || w * h > 3_000_000)
    throw new Error("Invalid frame size");
  return { encoded: buffer, png: PNG.sync.read(buffer) };
}
