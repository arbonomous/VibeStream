import { useState } from "react";
import { isTauri, sendTelemetry } from "../lib/tauri";
export function AudioSharing({ live }: { live: boolean }) {
  const [path, setPath] = useState("");
  const [notice, setNotice] = useState("");
  if (!isTauri) return null;
  return (
    <section
      style={{ border: "1px solid #3f3f46", borderRadius: 10, padding: 14 }}
    >
      <strong>Reviewed narration</strong>
      <p style={{ fontSize: 12, color: "#a1a1aa" }}>
        Optional. Share only a clip you have listened to. No microphone or
        system audio is captured. Use a 48 kHz mono PCM16 WAV.
      </p>
      <form
        style={{ display: "grid", gap: 8 }}
        onSubmit={async (event) => {
          event.preventDefault();
          try {
            await sendTelemetry("audio_start", { path: path.trim() });
            setNotice(
              "Clip requested. It only plays while the selected window is active; check the watch room.",
            );
          } catch {
            setNotice("Could not send audio command.");
          }
        }}
      >
        <input
          value={path}
          onChange={(event) => setPath(event.target.value)}
          aria-label="Reviewed WAV path"
          placeholder="Absolute local WAV path"
        />
        <button disabled={!live || !path.trim()}>
          Play reviewed clip to viewers
        </button>
        <button
          type="button"
          disabled={!live}
          onClick={async () => {
            try {
              await sendTelemetry("audio_stop", {});
              setNotice("Stop requested.");
            } catch {
              setNotice("Could not send audio command.");
            }
          }}
        >
          Stop narration
        </button>
      </form>
      {live && notice && <small role="status">{notice}</small>}
    </section>
  );
}
