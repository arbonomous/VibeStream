import { useMemo, useState } from "react";
import { scrubText } from "@vibestream/redaction-core";

const STATUSES = ["Agent Thinking", "Applying Diff", "Running Build", "Manual Edit"] as const;

/** Telemetry sidecar preview: what gets sent to viewers, after scrubbing. */
export function TelemetryPanel({ frozen }: { frozen: boolean }) {
  const [prompt, setPrompt] = useState("Add wind physics to the disc, keep it user friendly");
  const [status, setStatus] = useState<(typeof STATUSES)[number]>("Agent Thinking");
  const scrubbed = useMemo(() => scrubText(prompt, { skipRules: ["email-address", "ipv4-address"] }).text, [prompt]);

  return (
    <section style={panel}>
      <h2 style={h2}>Telemetry Sidecar</h2>
      <p style={sub}>Prompt feed + status broadcast to the watch room. Secret tokens are replaced with [REDACTED] before sending.</p>
      <label style={label}>
        Current AI prompt (type a fake key like sk-... to watch it vanish)
        <textarea value={prompt} onChange={(e) => setPrompt(e.target.value)} rows={3} style={textarea} disabled={frozen} />
      </label>
      <div style={outRow}>
        <span style={outLabel}>viewers see</span>
        <code style={outCode}>{scrubbed}</code>
      </div>
      <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginTop: 10 }}>
        {STATUSES.map((s) => (
          <button key={s} onClick={() => setStatus(s)} style={{ ...chip, ...(status === s ? chipOn : {}) }} disabled={frozen}>
            {s}
          </button>
        ))}
      </div>
    </section>
  );
}

const panel: React.CSSProperties = { border: "1px solid #27272a", borderRadius: 10, background: "#18181b", padding: 16 };
const h2: React.CSSProperties = { margin: 0, fontSize: 15 };
const sub: React.CSSProperties = { color: "#71717a", fontSize: 11, margin: "6px 0 12px" };
const label: React.CSSProperties = { display: "grid", gap: 6, fontSize: 11, color: "#a1a1aa" };
const textarea: React.CSSProperties = { background: "#09090b", border: "1px solid #27272a", borderRadius: 6, color: "#fafafa", fontFamily: "ui-monospace, Menlo, monospace", fontSize: 12, padding: 8, resize: "vertical" };
const outRow: React.CSSProperties = { display: "flex", gap: 8, alignItems: "baseline", marginTop: 8 };
const outLabel: React.CSSProperties = { fontSize: 10, color: "#10b981", textTransform: "uppercase", letterSpacing: 0.5 };
const outCode: React.CSSProperties = { fontSize: 12, color: "#d4d4d8" };
const chip: React.CSSProperties = { fontSize: 11, padding: "4px 10px", borderRadius: 999, border: "1px solid #27272a", background: "transparent", color: "#a1a1aa", cursor: "pointer" };
const chipOn: React.CSSProperties = { borderColor: "#f59e0b", color: "#f59e0b", background: "#f59e0b1a" };
