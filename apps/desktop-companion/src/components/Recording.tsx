import { useEffect, useState } from "react";
import { recordingStatus, sendTelemetry } from "../lib/tauri";

export function Recording({ live }: { live: boolean }) {
  const [directory, setDirectory] = useState("");
  const [state, setState] = useState("off");
  const [notice, setNotice] = useState("");
  useEffect(() => {
    if (!live) {
      setState("off");
      return;
    }
    const timer = setInterval(async () => {
      try {
        setState(await recordingStatus());
      } catch {
        /* local display only */
      }
    }, 600);
    return () => clearInterval(timer);
  }, [live]);
  const recording = state === "active";
  const busy = state === "finalizing";
  return (
    <section
      style={{
        border: "1px solid #3f3f46",
        borderRadius: 10,
        background: "#18181b",
        padding: 14,
      }}
    >
      <h2 style={{ fontSize: 15, margin: 0 }}>Record a local draft</h2>
      <p style={{ color: "#a1a1aa", fontSize: 12 }}>
        Off by default. Records scanned video without audio. Requires FFmpeg.
        Choose a private folder separate from any room asset directory. Nothing
        is uploaded.
      </p>
      <form
        style={{ display: "grid", gap: 8 }}
        onSubmit={async (event) => {
          event.preventDefault();
          setNotice("");
          try {
            await sendTelemetry(
              recording ? "recording_stop" : "recording_start",
              { directory: directory.trim() },
            );
          } catch {
            setNotice("Recording command couldn't reach the video helper.");
          }
        }}
      >
        <input
          aria-label="Private recording folder"
          placeholder="Absolute local folder"
          value={directory}
          onChange={(event) => setDirectory(event.target.value)}
          disabled={recording || busy}
        />
        <button disabled={!live || busy || (!recording && !directory.trim())}>
          {busy
            ? "Saving draft…"
            : recording
              ? "Stop and save recording"
              : "Start local recording"}
        </button>
      </form>
      <p style={{ color: "#a1a1aa", fontSize: 12 }} role="status">
        {notice ||
          (recording
            ? "Recording. Stop and save here before ending the broadcast."
            : state === "saved"
              ? "Draft saved in a new vibestream-draft folder. Review it before sharing."
              : state === "failed"
                ? "Recording failed. Check the folder and FFmpeg."
                : "No recording running.")}
      </p>
    </section>
  );
}
