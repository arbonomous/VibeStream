export interface AllowWindow {
  id: string;
  label: string;
  allowlisted: boolean;
}

export function AllowlistPanel({
  windows,
  source,
  onToggle,
}: {
  windows: AllowWindow[];
  source: "native" | "demo";
  onToggle: (id: string) => void;
}) {
  return (
    <section style={panel}>
      <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
        <h2 style={h2}>Window Allowlist</h2>
        <span
          style={{ ...srcPill, ...(source === "native" ? srcLive : srcDemo) }}
        >
          {source === "native" ? "live windows" : "demo windows"}
        </span>
      </div>
      <p style={sub}>
        Check the windows you might share, then choose one for the stream.
      </p>
      <ul
        style={{
          listStyle: "none",
          margin: 0,
          padding: 0,
          display: "grid",
          gap: 6,
          maxHeight: 260,
          overflowY: "auto",
        }}
      >
        {windows.length === 0 && (
          <li style={sub}>
            No windows found. Check Screen Recording permission and reopen the
            app.
          </li>
        )}
        {windows.map((w) => (
          <li key={w.id}>
            <label
              style={{
                ...row,
                borderColor: w.allowlisted ? "#10b98155" : "#27272a",
              }}
            >
              <input
                type="checkbox"
                checked={w.allowlisted}
                onChange={() => onToggle(w.id)}
              />
              <span
                style={{
                  color: w.allowlisted ? "#fafafa" : "#71717a",
                  overflow: "hidden",
                  textOverflow: "ellipsis",
                  whiteSpace: "nowrap",
                }}
              >
                {w.label}
              </span>
              <span
                style={{
                  marginLeft: "auto",
                  fontSize: 10,
                  color: w.allowlisted ? "#10b981" : "#ef4444",
                  flexShrink: 0,
                }}
              >
                {w.allowlisted ? "allowed" : "blocked"}
              </span>
            </label>
          </li>
        ))}
      </ul>
    </section>
  );
}

const panel: React.CSSProperties = {
  border: "1px solid #27272a",
  borderRadius: 10,
  background: "#18181b",
  padding: 16,
};
const h2: React.CSSProperties = { margin: 0, fontSize: 15 };
const srcPill: React.CSSProperties = {
  fontSize: 10,
  padding: "2px 8px",
  borderRadius: 999,
  border: "1px solid",
};
const srcLive: React.CSSProperties = {
  color: "#10b981",
  borderColor: "#10b98166",
  background: "#10b9811a",
};
const srcDemo: React.CSSProperties = {
  color: "#a1a1aa",
  borderColor: "#3f3f46",
  background: "transparent",
};
const sub: React.CSSProperties = {
  color: "#71717a",
  fontSize: 11,
  margin: "6px 0 12px",
};
const row: React.CSSProperties = {
  display: "flex",
  alignItems: "center",
  gap: 8,
  border: "1px solid",
  borderRadius: 6,
  padding: "8px 10px",
  fontSize: 12,
  cursor: "pointer",
};
