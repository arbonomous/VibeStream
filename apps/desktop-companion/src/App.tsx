import { useEffect, useMemo, useState } from "react";
import { RedactionPreviewMonitor } from "./components/RedactionPreviewMonitor";
import { AllowlistPanel } from "./components/AllowlistPanel";
import { TelemetryPanel } from "./components/TelemetryPanel";
import { mockScreen, processLines, DEMO_WINDOWS } from "./lib/pipeline";

export function App() {
  const [allowlist, setAllowlist] = useState<string[]>(DEMO_WINDOWS.filter((w) => w.allowlisted).map((w) => w.id));
  const [injectKeys, setInjectKeys] = useState(() =>
    typeof window !== "undefined" && window.location.search.includes("demo=inject"),
  );
  const [frozen, setFrozen] = useState(false);
  const [focused] = useState("ide");

  // Panic hotkey: Cmd+Shift+X / Ctrl+Shift+X freezes video, mutes audio and
  // purges the trailing 30s ring buffer (Rust side does the real purge).
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if ((e.metaKey || e.ctrlKey) && e.shiftKey && e.key.toLowerCase() === "x") {
        e.preventDefault();
        setFrozen((f) => !f);
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const masked = useMemo(
    () => processLines(mockScreen(focused, injectKeys), allowlist, focused),
    [allowlist, injectKeys, focused],
  );

  return (
    <main style={{ maxWidth: 1100, margin: "0 auto", padding: 20, display: "grid", gap: 16 }}>
      <header style={{ display: "flex", alignItems: "center", gap: 10 }}>
        <span style={logo}>⌁</span>
        <h1 style={{ margin: 0, fontSize: 18 }}>VibeStream Broadcaster</h1>
        <span style={{ ...pill, ...(frozen ? pillDanger : pillShield) }}>
          {frozen ? "SHIELD PAUSED THE STREAM" : "Zero-Leak Shield Active"}
        </span>
        <div style={{ marginLeft: "auto", display: "flex", gap: 8 }}>
          <button style={btnGhost} onClick={() => setInjectKeys((v) => !v)}>
            {injectKeys ? "Clear fake keys" : "Inject fake API keys (test)"}
          </button>
          <button style={frozen ? btnShield : btnDanger} onClick={() => setFrozen((f) => !f)}>
            {frozen ? "Resume stream" : "PANIC (⌘⇧X)"}
          </button>
        </div>
      </header>
      <div style={{ display: "grid", gridTemplateColumns: "2fr 1fr", gap: 16, alignItems: "start" }}>
        <RedactionPreviewMonitor lines={masked} frozen={frozen} />
        <div style={{ display: "grid", gap: 16 }}>
          <AllowlistPanel allowlist={allowlist} onToggle={(id) => setAllowlist((a) => (a.includes(id) ? a.filter((x) => x !== id) : [...a, id]))} />
          <TelemetryPanel frozen={frozen} />
        </div>
      </div>
      <p style={{ color: "#52525b", fontSize: 11 }}>
        Control UI runs against the shared redaction-core engine. Native capture (ScreenCaptureKit / Graphics.Capture),
        global hotkey registration and the 30s ring buffer live in src-tauri and require the Tauri build.
      </p>
    </main>
  );
}

const logo: React.CSSProperties = { width: 30, height: 30, display: "grid", placeItems: "center", borderRadius: 8, background: "#10b981", color: "#000", fontWeight: 700 };
const pill: React.CSSProperties = { fontSize: 11, padding: "3px 10px", borderRadius: 999, border: "1px solid" };
const pillShield: React.CSSProperties = { color: "#10b981", borderColor: "#10b98166", background: "#10b9811a" };
const pillDanger: React.CSSProperties = { color: "#ef4444", borderColor: "#ef444466", background: "#ef44441a" };
const btnGhost: React.CSSProperties = { fontSize: 12, padding: "6px 12px", borderRadius: 8, border: "1px solid #27272a", background: "transparent", color: "#d4d4d8", cursor: "pointer" };
const btnDanger: React.CSSProperties = { fontSize: 12, padding: "6px 12px", borderRadius: 8, border: "1px solid #ef4444", background: "#ef44441a", color: "#ef4444", cursor: "pointer", fontWeight: 600 };
const btnShield: React.CSSProperties = { ...btnDanger, borderColor: "#10b981", background: "#10b9811a", color: "#10b981" };
