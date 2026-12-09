import { DEMO_WINDOWS } from "../lib/pipeline";

export function AllowlistPanel({
  allowlist,
  onToggle,
}: {
  allowlist: string[];
  onToggle: (id: string) => void;
}) {
  return (
    <section style={panel}>
      <h2 style={h2}>Window Allowlist</h2>
      <p style={sub}>Only checked windows can appear on stream. Everything else is occluded at the OS capture layer.</p>
      <ul style={{ listStyle: "none", margin: 0, padding: 0, display: "grid", gap: 6 }}>
        {DEMO_WINDOWS.map((w) => {
          const on = allowlist.includes(w.id);
          return (
            <li key={w.id}>
              <label style={{ ...row, borderColor: on ? "#10b98155" : "#27272a" }}>
                <input type="checkbox" checked={on} onChange={() => onToggle(w.id)} />
                <span style={{ color: on ? "#fafafa" : "#71717a" }}>{w.label}</span>
                <span style={{ marginLeft: "auto", fontSize: 10, color: on ? "#10b981" : "#ef4444" }}>
                  {on ? "visible" : "occluded"}
                </span>
              </label>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

const panel: React.CSSProperties = { border: "1px solid #27272a", borderRadius: 10, background: "#18181b", padding: 16 };
const h2: React.CSSProperties = { margin: 0, fontSize: 15 };
const sub: React.CSSProperties = { color: "#71717a", fontSize: 11, margin: "6px 0 12px" };
const row: React.CSSProperties = { display: "flex", alignItems: "center", gap: 8, border: "1px solid", borderRadius: 6, padding: "8px 10px", fontSize: 12, cursor: "pointer" };
