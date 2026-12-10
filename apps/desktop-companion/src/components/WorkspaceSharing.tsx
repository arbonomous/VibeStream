import { useEffect, useState } from "react";
import { workspaceStatus, sendTelemetry } from "../lib/tauri";

export function WorkspaceSharing({ live }: { live: boolean }) {
  const [root, setRoot] = useState("");
  const [paths, setPaths] = useState("");
  const [events, setEvents] = useState(false);
  const [state, setState] = useState("off");
  const [error, setError] = useState("");
  useEffect(() => {
    if (!live) {
      setState("off");
      setError("");
      return;
    }
    let ended = false;
    const timer = setInterval(async () => {
      try {
        const value = await workspaceStatus();
        if (!ended) setState(value);
      } catch {
        if (!ended) setState("off");
      }
    }, 800);
    return () => {
      ended = true;
      clearInterval(timer);
    };
  }, [live]);
  const enabled = state === "active";
  const waiting = state === "starting";
  return (
    <section
      style={{
        border: "1px solid #3f3f46",
        borderRadius: 10,
        background: "#18181b",
        padding: 14,
      }}
    >
      <h2 style={{ fontSize: 15, margin: 0 }}>Automatic workspace sharing</h2>
      <p style={{ fontSize: 12, color: "#a1a1aa" }}>
        Off by default. Turn it on per stream. New diffs in explicitly listed
        tracked files and optional new events in the dedicated local feed will
        be shared. Do not list files with private code.
      </p>
      <form
        style={{ display: "grid", gap: 8 }}
        onSubmit={async (event) => {
          event.preventDefault();
          setError("");
          try {
            if (enabled) {
              await sendTelemetry("workspace_stop", {});
              return;
            }
            setState("starting");
            await sendTelemetry("workspace_start", {
              root: root.trim(),
              paths: paths
                .split("\n")
                .map((x) => x.trim())
                .filter(Boolean),
              events,
            });
          } catch {
            setError("Couldn't change workspace sharing.");
            setState("off");
          }
        }}
      >
        <input
          value={root}
          onChange={(event) => setRoot(event.target.value)}
          aria-label="Absolute selected workspace path"
          placeholder="Absolute Git project path"
          disabled={enabled || waiting}
        />
        <textarea
          value={paths}
          onChange={(event) => setPaths(event.target.value)}
          aria-label="Exact allowed file paths"
          placeholder="Exact relative tracked paths, one per line"
          rows={3}
          disabled={enabled || waiting}
        />
        <label style={{ fontSize: 12 }}>
          <input
            type="checkbox"
            checked={events}
            onChange={(event) => setEvents(event.target.checked)}
            disabled={enabled || waiting}
          />{" "}
          Read new events from vibestream-events.jsonl
        </label>
        <button
          disabled={
            !live ||
            waiting ||
            (!enabled && (!root.trim() || (!paths.trim() && !events)))
          }
        >
          {enabled
            ? "Stop automatic sharing"
            : waiting
              ? "Checking workspace…"
              : "Start automatic sharing"}
        </button>
      </form>
      <p role="status" style={{ fontSize: 12, color: "#a1a1aa" }}>
        {error ||
          (state === "rejected"
            ? "Not started. Check the repository root and allowed paths."
            : enabled
              ? "Sharing new scoped events only."
              : "No workspace files are being tracked.")}
      </p>
    </section>
  );
}
