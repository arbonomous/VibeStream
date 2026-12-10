import { useState } from "react";
import { scrubText } from "@vibestream/redaction-core";
import { sendTelemetry } from "../lib/tauri";

const statuses = [
  "Agent Thinking",
  "Applying Diff",
  "Running Build",
  "Manual Edit",
];
const control: React.CSSProperties = {
  padding: 7,
  borderRadius: 6,
  border: "1px solid #3f3f46",
  background: "#09090b",
  color: "#e4e4e7",
};

export function TelemetryPanel({ live }: { live: boolean }) {
  const [kind, setKind] = useState<"prompt" | "diff" | "build_succeeded">(
    "prompt",
  );
  const [text, setText] = useState("");
  const [label, setLabel] = useState("");
  const [notice, setNotice] = useState("");
  const [pending, setPending] = useState(false);
  const cleanText = scrubText(text).text.trim();
  const cleanLabel = scrubText(label).text.trim();

  async function share(channel: string, data: unknown, reset = false) {
    if (!live || pending) return;
    setPending(true);
    try {
      await sendTelemetry(channel, data);
      setNotice("Sent to the live connection.");
      if (reset) {
        setText("");
        setLabel("");
      }
    } catch (e) {
      setNotice(`Not sent: ${String(e)}`);
    } finally {
      setPending(false);
    }
  }

  return (
    <section
      style={{
        border: "1px solid #3f3f46",
        borderRadius: 10,
        background: "#18181b",
        padding: 14,
      }}
    >
      <h2 style={{ margin: "0 0 6px", fontSize: 15 }}>Share with the room</h2>
      <p style={{ color: "#a1a1aa", margin: "0 0 10px", fontSize: 12 }}>
        Nothing is collected from your editor or clipboard. Review the scrubbed
        preview, then share only what you want viewers to see.
      </p>
      <form
        style={{ display: "grid", gap: 8 }}
        onSubmit={(event) => {
          event.preventDefault();
          void share(
            kind,
            kind === "prompt"
              ? { model: cleanLabel, text: cleanText }
              : kind === "diff"
                ? { file: cleanLabel, patch: cleanText }
                : { label: cleanLabel },
            true,
          );
        }}
      >
        <select
          aria-label="What to share"
          style={control}
          value={kind}
          onChange={(e) => {
            setKind(e.target.value as typeof kind);
            setText("");
            setLabel("");
            setNotice("");
          }}
        >
          <option value="prompt">Prompt</option>
          <option value="diff">Diff excerpt</option>
          <option value="build_succeeded">Build passed</option>
        </select>
        <input
          aria-label={
            kind === "prompt"
              ? "Model label"
              : kind === "diff"
                ? "File label"
                : "Build label"
          }
          style={control}
          value={label}
          maxLength={kind === "prompt" ? 40 : 90}
          onChange={(e) => setLabel(e.target.value)}
          placeholder={
            kind === "prompt"
              ? "Model (optional)"
              : kind === "diff"
                ? "File (optional)"
                : "Build label (optional)"
          }
        />
        {kind !== "build_succeeded" && (
          <textarea
            aria-label="Text to share"
            style={control}
            rows={4}
            maxLength={kind === "diff" ? 2500 : 1600}
            placeholder="Paste only what you want to share"
            value={text}
            onChange={(e) => setText(e.target.value)}
          />
        )}
        <div
          style={{
            ...control,
            fontSize: 12,
            whiteSpace: "pre-wrap",
            overflowWrap: "anywhere",
            maxHeight: 145,
            overflow: "auto",
          }}
        >
          {cleanLabel ||
            (kind === "build_succeeded" ? "Build passed" : "Scrubbed preview")}
          {cleanText && `\n${cleanText}`}
        </div>
        <button
          style={control}
          disabled={
            !live || pending || (kind !== "build_succeeded" && !cleanText)
          }
        >
          {live ? "Share with viewers" : "Go live to share"}
        </button>
      </form>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 4, marginTop: 8 }}>
        {statuses.map((status) => (
          <button
            key={status}
            style={{ ...control, fontSize: 11 }}
            disabled={!live || pending}
            onClick={() => share("status", status)}
          >
            {status}
          </button>
        ))}
      </div>
      {notice && (
        <p
          role="status"
          style={{ color: "#a1a1aa", fontSize: 12, marginBottom: 0 }}
        >
          {notice}
        </p>
      )}
    </section>
  );
}
