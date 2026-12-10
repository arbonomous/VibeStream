import { useEffect, useRef, useState } from "react";
import {
  experimentalMicrophoneEnabled,
  isTauri,
  microphoneActive,
  sendTelemetry,
} from "../lib/tauri";

type Input = { id: string; label: string };
type Capture = { halt(): void };
export function MicrophoneSharing({ live }: { live: boolean }) {
  const [inputs, setInputs] = useState<Input[]>([]);
  const [id, setId] = useState("");
  const [status, setStatus] = useState("Off");
  const [active, setActive] = useState(false);
  const [enabled, setEnabled] = useState(false);
  useEffect(() => {
    if (isTauri)
      void experimentalMicrophoneEnabled()
        .then(setEnabled)
        .catch(() => {});
  }, []);
  const session = useRef<Capture | null>(null);
  const attempt = useRef(0);
  const available = useRef(live);
  available.current = live;
  function stop(message = "Off") {
    attempt.current++;
    session.current?.halt();
    session.current = null;
    setActive(false);
    setStatus(message);
    void sendTelemetry("microphone_stop", {}).catch(() => {});
  }
  useEffect(() => {
    if (!live && session.current) stop();
  }, [live]);
  useEffect(
    () => () => {
      attempt.current++;
      session.current?.halt();
    },
    [],
  );
  if (!isTauri || !enabled) return null;
  async function list() {
    if (!navigator.mediaDevices?.enumerateDevices) {
      setStatus("No audio input API is available.");
      return;
    }
    try {
      const options = (await navigator.mediaDevices.enumerateDevices())
        .filter(
          (d) =>
            d.kind === "audioinput" &&
            d.deviceId &&
            d.deviceId !== "default" &&
            d.deviceId !== "communications",
        )
        .map((device, i) => ({
          id: device.deviceId,
          label: device.label || `Audio input ${i + 1}`,
        }));
      setId("");
      setInputs(options);
      setStatus(
        options.length
          ? "Select an input."
          : "No selectable input. Check system microphone permissions. No default input is used.",
      );
    } catch {
      setStatus("No selectable input is available.");
    }
  }
  async function start() {
    if (!id || !live || session.current) return;
    const nonce = ++attempt.current;
    setStatus("Waiting for the selected input…");
    let context: AudioContext | undefined;
    let stream: MediaStream | undefined;
    let timer: ReturnType<typeof setInterval> | undefined;
    let processor: ScriptProcessorNode | undefined;
    let sent = false;
    const halt = () => {
      if (timer) clearInterval(timer);
      if (processor) {
        processor.onaudioprocess = null;
        processor.disconnect();
      }
      stream?.getTracks().forEach((t) => t.stop());
      if (context) void context.close().catch(() => {});
    };
    session.current = { halt };
    setActive(true);
    try {
      context = new AudioContext({ sampleRate: 48_000 });
      if (context.sampleRate !== 48_000) throw new Error();
      await context.resume();
      stream = await navigator.mediaDevices.getUserMedia({
        audio: { deviceId: { exact: id }, channelCount: 1 },
        video: false,
      });
      if (nonce !== attempt.current || !available.current) {
        halt();
        return;
      }
      const track = stream.getAudioTracks()[0];
      if (
        stream.getAudioTracks().length !== 1 ||
        track?.getSettings().deviceId !== id
      )
        throw new Error();
      track.addEventListener("ended", () => {
        if (nonce === attempt.current) stop("Selected input stopped.");
      });
      const input = context.createMediaStreamSource(stream);
      processor = context.createScriptProcessor(1024, 1, 1);
      const silence = context.createGain();
      silence.gain.value = 0;
      let position = 0,
        waiting = false,
        started = false;
      const data = new Uint8Array(1920);
      const view = new DataView(data.buffer);
      processor.onaudioprocess = (event) => {
        if (!started || nonce !== attempt.current || !available.current) return;
        for (const sample of event.inputBuffer.getChannelData(0)) {
          view.setInt16(
            position * 2,
            Math.round(Math.max(-1, Math.min(1, sample)) * 32767),
            true,
          );
          if (++position < 960) continue;
          position = 0;
          if (waiting) continue;
          waiting = true;
          void sendTelemetry(
            "microphone_pcm",
            btoa(String.fromCharCode(...data)),
          )
            .catch(() => {
              if (nonce === attempt.current) stop("Audio ended.");
            })
            .finally(() => {
              waiting = false;
            });
        }
      };
      input.connect(processor);
      processor.connect(silence);
      silence.connect(context.destination);
      await sendTelemetry("microphone_start", {});
      if (nonce !== attempt.current || !available.current) {
        halt();
        return;
      }
      setStatus(
        "Refocus the shared window within eight seconds to start audio.",
      );
      const startAt = Date.now();
      timer = setInterval(
        () =>
          void microphoneActive()
            .then((on) => {
              if (nonce !== attempt.current) return;
              if (on) {
                started = true;
                sent = true;
                setStatus("Microphone live. No audio is recorded.");
              } else if (sent || Date.now() - startAt > 8200)
                stop(
                  "Microphone off. Privacy or connection interrupted it; start again to resume.",
                );
            })
            .catch(() => {
              if (nonce === attempt.current) stop("Microphone off.");
            }),
        180,
      );
    } catch {
      if (nonce === attempt.current)
        stop(
          "Microphone is unavailable, permission was declined, or the selected input changed.",
        );
      else halt();
    }
  }
  return (
    <section
      style={{
        padding: 14,
        display: "grid",
        gap: 8,
        border: "1px solid #3f3f46",
        borderRadius: 10,
      }}
    >
      <strong>Live microphone (experimental)</strong>
      <p style={{ fontSize: 12, color: "#a1a1aa", margin: 0 }}>
        Off by default. Select one input while live. Audio is not redacted or
        recorded. Refocus the shared window within eight seconds after starting.
        Privacy mode and capture interruptions stop it.
      </p>
      <button disabled={!live || active} onClick={() => void list()}>
        List inputs without starting
      </button>
      <select
        aria-label="Microphone input"
        value={id}
        onChange={(event) => setId(event.target.value)}
        disabled={!live || active}
      >
        <option value="">Choose an input</option>
        {inputs.map((input) => (
          <option key={input.id} value={input.id}>
            {input.label}
          </option>
        ))}
      </select>
      <button
        disabled={!live || (!active && !id)}
        onClick={() => (active ? stop() : void start())}
      >
        {active ? "Turn microphone off" : "Share selected microphone"}
      </button>
      <small role="status">{status}</small>
    </section>
  );
}
