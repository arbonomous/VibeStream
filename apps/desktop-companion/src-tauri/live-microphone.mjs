// Accept only bounded PCM frames supplied by the explicit local microphone control.
const rate = 48_000,
  samples = 960,
  packetBytes = 1920;
export async function openMicrophoneTrack(lk, room, safe, onStop) {
  if (!safe()) return null;
  const source = new lk.AudioSource(rate, 1, 60);
  const track = lk.LocalAudioTrack.createAudioTrack(
    "selected-microphone",
    source,
  );
  let publication,
    timer,
    closed = false,
    waiting = false,
    last = -Infinity;
  let received = performance.now();
  async function stop() {
    if (closed) return;
    closed = true;
    clearInterval(timer);
    onStop?.();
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
    if (!safe()) {
      await stop();
      return null;
    }
    timer = setInterval(() => {
      if (!safe() || performance.now() - received > 1000)
        void stop().catch(() => {});
    }, 25);
  } catch (error) {
    await stop().catch(() => {});
    throw error;
  }
  function push(value) {
    if (closed || !safe()) {
      void stop().catch(() => {});
      return;
    }
    const now = performance.now();
    if (
      waiting ||
      now - last < 14 ||
      typeof value !== "string" ||
      value.length !== 2560 ||
      !/^[A-Za-z0-9+/]+$/.test(value)
    )
      return;
    const bytes = Buffer.from(value, "base64");
    if (bytes.length !== packetBytes) return;
    received = now;
    last = now;
    const frame = new Int16Array(samples);
    for (let i = 0; i < samples; i++) frame[i] = bytes.readInt16LE(i * 2);
    waiting = true;
    void source
      .captureFrame(new lk.AudioFrame(frame, rate, 1, samples))
      .catch(stop)
      .catch(() => {})
      .finally(() => {
        waiting = false;
      });
  }
  return {
    push,
    stop,
    get active() {
      return !closed;
    },
  };
}
