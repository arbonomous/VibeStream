import { useMemo } from "react";
import { MaskedLine } from "../lib/pipeline";

/** Exactly what viewers see after privacy masking, updated per frame. */
export function RedactionPreviewMonitor({
  lines,
  frozen,
  frameUrl,
  frameError,
  frameRedacted,
  frameBoxes,
}: {
  lines: MaskedLine[];
  frozen: boolean;
  /** Live captured frame (data URL). When set, the mock lines are replaced. */
  frameUrl?: string | null;
  /** Last capture error (e.g. permission denied, window gone). */
  frameError?: string | null;
  /** Redaction state of the live frame. */
  frameRedacted?: boolean;
  frameBoxes?: number;
}) {
  const maskedCount = useMemo(
    () => lines.filter((l) => l.masked).length,
    [lines],
  );
  return (
    <section style={panel}>
      <header style={panelHeader}>
        <h2 style={h2}>Redaction Preview Monitor</h2>
        <span
          style={{
            ...pill,
            ...(frozen
              ? pillDanger
              : frameUrl && !frameRedacted
                ? pillWarn
                : pillShield),
          }}
        >
          {frozen
            ? "Broadcast stopped"
            : frameUrl && frameRedacted
              ? `OCR scan: ${frameBoxes ?? 0} redaction${frameBoxes === 1 ? "" : "s"} burned in`
              : frameUrl
                ? "Frame not available"
                : `${maskedCount} masked region${maskedCount === 1 ? "" : "s"}`}
        </span>
      </header>
      <div style={{ ...monitor, opacity: frozen ? 0.15 : 1 }}>
        {frameUrl ? (
          <img
            src={frameUrl}
            alt="live window frame"
            style={{ width: "100%", display: "block", borderRadius: 4 }}
          />
        ) : frameError ? (
          <div
            style={{
              color: "#f59e0b",
              fontSize: 12,
              padding: 20,
              textAlign: "center",
            }}
          >
            {frameError}
          </div>
        ) : (
          lines.map((l) => (
            <div key={l.id} style={lineRow}>
              <span style={winTag}>{l.windowId}</span>
              {l.masked ? (
                <span
                  style={
                    l.rules[0] === "window-not-allowlisted" ? awayCard : maskBox
                  }
                  title={l.rules.join(", ")}
                >
                  {l.rules[0] === "window-not-allowlisted"
                    ? "▒ Private Window / Streamer Away ▒"
                    : l.safeText}
                </span>
              ) : (
                <code style={code}>{l.text}</code>
              )}
            </div>
          ))
        )}
      </div>
      <p style={hint}>
        Local preview. Masking is applied before sending, but OCR can miss
        sensitive text.
      </p>
    </section>
  );
}

const panel: React.CSSProperties = {
  border: "1px solid #27272a",
  borderRadius: 10,
  background: "#18181b",
  padding: 16,
};
const panelHeader: React.CSSProperties = {
  display: "flex",
  justifyContent: "space-between",
  alignItems: "center",
  marginBottom: 12,
};
const h2: React.CSSProperties = { margin: 0, fontSize: 15 };
const pill: React.CSSProperties = {
  fontSize: 11,
  padding: "3px 10px",
  borderRadius: 999,
  border: "1px solid",
};
const pillShield: React.CSSProperties = {
  color: "#10b981",
  borderColor: "#10b98166",
  background: "#10b9811a",
};
const pillDanger: React.CSSProperties = {
  color: "#ef4444",
  borderColor: "#ef444466",
  background: "#ef44441a",
};
const pillWarn: React.CSSProperties = {
  color: "#f59e0b",
  borderColor: "#f59e0b66",
  background: "#f59e0b1a",
};
const monitor: React.CSSProperties = {
  background: "#000",
  borderRadius: 8,
  border: "1px solid #27272a",
  padding: 12,
  minHeight: 120,
  fontFamily: "ui-monospace, Menlo, monospace",
  fontSize: 12,
  transition: "opacity .15s",
};
const lineRow: React.CSSProperties = {
  display: "flex",
  gap: 8,
  alignItems: "center",
  padding: "2px 0",
};
const winTag: React.CSSProperties = {
  color: "#52525b",
  fontSize: 10,
  width: 70,
  flexShrink: 0,
};
const code: React.CSSProperties = { color: "#d4d4d8", whiteSpace: "pre-wrap" };
const maskBox: React.CSSProperties = {
  background: "#000",
  color: "#000",
  borderRadius: 2,
  border: "1px dashed #ef4444",
  padding: "0 4px",
  userSelect: "none",
};
const awayCard: React.CSSProperties = {
  color: "#f59e0b",
  border: "1px solid #f59e0b55",
  borderRadius: 4,
  padding: "2px 8px",
  fontSize: 11,
};
const hint: React.CSSProperties = {
  color: "#52525b",
  fontSize: 11,
  marginTop: 10,
  marginBottom: 0,
};
