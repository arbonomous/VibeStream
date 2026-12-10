// Keep the recent draft tail in memory only. No non-finalized tail data is
// sent to the encoder; disarming it drops the references immediately.
export function recordingTail(ms, maxFrames, maxBytes) {
  let frames = [];
  let size = 0;
  let count = 0;
  const duration = () => count;
  function put(png, now, emit) {
    for (; frames.length && now - frames[0].at >= ms;) {
      const item = frames.shift();
      size -= item.png.length;
      emit(item.png);
    }
    if (frames.length >= maxFrames || size + png.length > maxBytes) return null;
    frames.push({ png, at: now });
    size += png.length;
    return count++;
  }
  function flush(emit) {
    for (const entry of frames) emit(entry.png);
    clear();
  }
  function clear() {
    frames = [];
    size = 0;
  }
  return { duration, put, clear, flush };
}
