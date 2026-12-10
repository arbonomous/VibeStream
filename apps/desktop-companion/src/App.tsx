import { useEffect, useMemo, useRef, useState } from "react";
import { RedactionPreviewMonitor } from "./components/RedactionPreviewMonitor";
import { AllowlistPanel, type AllowWindow } from "./components/AllowlistPanel";
import { TelemetryPanel } from "./components/TelemetryPanel";
import { mockScreen, processLines, DEMO_WINDOWS } from "./lib/pipeline";
import { fetchWindows, pushAllowlist, captureFrame, isTauri, startPublishNative, stopPublishNative, setPublishWindowNative } from "./lib/tauri";
import { goLive, type PublisherHandle } from "./lib/publisher";

const DEMO_ALLOW_WINDOWS: AllowWindow[] = DEMO_WINDOWS.map((w) => ({
  id: w.id,
  label: w.label,
  allowlisted: w.allowlisted,
}));

const PREFER_NATIVE = true;

export function App() {
  const [windows, setWindows] = useState<AllowWindow[]>(DEMO_ALLOW_WINDOWS);
  const [windowSource, setWindowSource] = useState<"native" | "demo">("demo");
  const [injectKeys, setInjectKeys] = useState(() =>
    typeof window !== "undefined" && window.location.search.includes("demo=inject"),
  );
  const [frozen, setFrozen] = useState(false);
  const [focused] = useState("ide");
  const [focusedWindowId, setFocusedWindowId] = useState<string | null>(null);
  const [frameUrl, setFrameUrl] = useState<string | null>(null);
  const [frameError, setFrameError] = useState<string | null>(null);
  const [frameRedacted, setFrameRedacted] = useState(false);
  const [frameBoxes, setFrameBoxes] = useState(0);
  const [live, setLive] = useState(false);
  const [publishEngine, setPublishEngine] = useState<"webview" | "native" | null>(null);
  const [publishError, setPublishError] = useState<string | null>(null);
  const publishCanvas = useRef<HTMLCanvasElement>(null);
  const publisher = useRef<PublisherHandle | null>(null);

  const STREAM_SLUG = "frostridge-live"; // matches the demo stream in apps/web

  // Real window list via ScreenCaptureKit when running inside Tauri.
  useEffect(() => {
    let cancelled = false;
    const refresh = () =>
      fetchWindows().then((list) => {
        if (cancelled || !list) return;
        setWindowSource(list.source);
        // Re-poll so windows opened after launch (TextEdit, Notes) show up;
        // keep the user's existing allowlist choices for windows already known.
        setWindows((prev) =>
          list.windows.map((w) => ({
            id: w.id,
            label: `${w.app} - ${w.title}`,
            allowlisted: prev.find((p) => p.id === w.id)?.allowlisted ?? w.allowlisted,
          })),
        );
      });
    refresh();
    const timer = setInterval(refresh, 3000);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, []);

  const allowlist = useMemo(() => windows.filter((w) => w.allowlisted).map((w) => w.id), [windows]);

  // Never silently select another window when the selected one disappears.
  // The select must have a real empty option rather than looking selected.
  const focusedAllowed = focusedWindowId !== null && allowlist.includes(focusedWindowId);
  useEffect(() => {
    if (windowSource !== "native" || !focusedWindowId || focusedAllowed) return;
    setFocusedWindowId(null);
    if (live && publishEngine === "native") {
      stopPublishNative().catch(() => {});
      setLive(false);
      setPublishEngine(null);
    }
  }, [focusedWindowId, focusedAllowed, windowSource, live, publishEngine]);

  // Poll the focused allowlisted window. OCR takes a beat, so: never run
  // two captures at once (in-flight guard), 2s cadence, and keep the last
  // good frame on screen when a capture fails or is slow.
  const inFlight = useRef(false);
  const currentWindow = useRef<string | null>(null);
  useEffect(() => {
    currentWindow.current = focusedWindowId;
    if (live && publishEngine === "native" && focusedWindowId) {
      setPublishWindowNative(focusedWindowId).catch(() => {});
    }
  }, [focusedWindowId, live, publishEngine]);
  useEffect(() => {
    setFrameUrl(null); // window switched: drop the previous window's frame
    setFrameRedacted(false);
    setFrameError(null);
  }, [focusedWindowId]);
  useEffect(() => {
    if (!isTauri || windowSource !== "native" || !focusedWindowId || !focusedAllowed || frozen) return;
    let cancelled = false;
    const tick = () => {
      if (inFlight.current) return;
      inFlight.current = true;
      const wid = focusedWindowId;
      captureFrame(wid)
        .then((f) => {
          if (cancelled || currentWindow.current !== wid) return;
          setFrameUrl(`data:image/png;base64,${f.png_base64}`);
          setFrameRedacted(f.redacted);
          setFrameBoxes(f.boxes);
          setFrameError(null);
        })
        .catch((e) => {
          if (cancelled) return;
          setFrameError(String(e)); // keep last frame visible
        })
        .finally(() => {
          inFlight.current = false;
        });
    };
    tick();
    const id = setInterval(tick, 2000);
    return () => {
      cancelled = true;
      clearInterval(id);
    };
  }, [focusedWindowId, focusedAllowed, windowSource, frozen]);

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

  // Zero-leak gate: only frames OCR-verified as redacted may reach the
  // canvas that LiveKit publishes. Unredacted frames never get drawn.
  useEffect(() => {
    if (!live || !frameUrl || !frameRedacted) return;
    const canvas = publishCanvas.current;
    if (!canvas) return;
    const img = new Image();
    img.onload = () => {
      canvas.width = img.naturalWidth;
      canvas.height = img.naturalHeight;
      canvas.getContext("2d")?.drawImage(img, 0, 0);
    };
    img.src = frameUrl;
  }, [live, frameUrl, frameRedacted]);

  const goLiveBlockReason: string | null = !isTauri
    ? "Go Live needs the desktop app (npm run tauri dev), not a browser tab"
    : windowSource !== "native"
      ? "No live windows yet - grant Screen Recording permission, then relaunch"
      : !focusedAllowed
        ? "Pick a focused window to capture (dropdown above the preview)"
        : frozen
          ? "Stream is paused - hit Resume stream first"
          : !frameUrl
            ? "Waiting for the first captured frame..."
            : !frameRedacted
              ? "Frames are not redacted - run: brew install tesseract, then wait a few seconds"
              : null;

  async function startStop() {
    if (live) {
      await publisher.current?.stop();
      publisher.current = null;
      if (publishEngine === "native") await stopPublishNative().catch(() => {});
      setLive(false);
      setPublishEngine(null);
      return;
    }
    setPublishError(null);
    // Primary: publish straight from the webview.
    try {
      // WKWebView never delivers frames from the hidden canvas track (LiveKit "publish time out"),
      // so the native helper is the primary engine; webview stays as the fallback.
      if (PREFER_NATIVE) throw new Error("native engine preferred");
      const canvas = publishCanvas.current;
      if (!canvas) throw new Error("publish canvas missing");
      publisher.current = await goLive({
        slug: STREAM_SLUG,
        canvas,
        onTelemetry: (send) => send("status", "Manual Edit"),
      });
      setLive(true);
      setPublishEngine("webview");
      return;
    } catch (e) {
      console.warn("webview publish failed, trying native helper:", e);
    }
    // Fallback: Rust spawns the Node rtc-node helper and pipes redacted frames.
    try {
      if (!focusedWindowId) throw new Error("pick a focused window first");
      await startPublishNative(focusedWindowId, STREAM_SLUG);
      setLive(true);
      setPublishEngine("native");
    } catch (e) {
      setPublishError(
        `webview publish failed, and native fallback failed too: ${String(e)}. ` +
          `Check that node is on PATH and @livekit/rtc-node installed (npm install in apps/desktop-companion).`,
      );
    }
  }

  function toggle(id: string) {
    setWindows((ws) => {
      const next = ws.map((w) => (w.id === id ? { ...w, allowlisted: !w.allowlisted } : w));
      pushAllowlist(next.filter((w) => w.allowlisted).map((w) => w.id));
      return next;
    });
  }

  // The preview frames are still simulated this step, so they use the demo
  // window ids (ide/terminal/localhost), not the live allowlist ids.
  const masked = useMemo(
    () => processLines(mockScreen(focused, injectKeys), ["ide", "terminal", "localhost"], focused),
    [injectKeys, focused],
  );

  return (
    <main style={{ maxWidth: 1400, margin: "0 auto", padding: 20, display: "grid", gap: 16 }}>
      <header style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
        <span style={logo}>⌁</span>
        <h1 style={{ margin: 0, fontSize: 18 }}>VibeStream Broadcaster</h1>
        <span style={{ ...pill, ...(frozen ? pillDanger : pillShield) }}>
          {frozen ? "SHIELD PAUSED THE STREAM" : "OCR Redaction Active"}
        </span>
        {live && <span style={{ ...pill, ...pillLive }}>LIVE to {STREAM_SLUG}{publishEngine ? ` (${publishEngine})` : ""}</span>}
        <div style={{ marginLeft: "auto", display: "flex", gap: 8 }}>
          <button style={btnGhost} onClick={() => setInjectKeys((v) => !v)}>
            {injectKeys ? "Clear fake keys" : "Inject fake API keys (test)"}
          </button>
          <span style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 2 }}>
            <button
              style={{
                ...(live ? btnDanger : btnPrimary),
                ...(!live && goLiveBlockReason ? { opacity: 0.5, cursor: "not-allowed" } : {}),
              }}
              disabled={!live && goLiveBlockReason !== null}
              title={!live && goLiveBlockReason ? goLiveBlockReason : undefined}
              onClick={startStop}
            >
              {live ? "Stop stream" : "Go Live"}
            </button>
            {!live && goLiveBlockReason && (
              <span style={{ fontSize: 10, color: "#f59e0b", maxWidth: 220 }}>{goLiveBlockReason}</span>
            )}
          </span>
          <button style={frozen ? btnShield : btnDanger} onClick={() => setFrozen((f) => !f)}>
            {frozen ? "Resume stream" : "PANIC (⌘⇧X)"}
          </button>
        </div>
      </header>
      <div style={{ display: "flex", gap: 16, alignItems: "flex-start" }}>
        <div style={{ flex: 1, minWidth: 0, display: "grid", gap: 10 }}>
        {windowSource === "native" && (
          <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 12, color: "#a1a1aa" }}>
            Focused window (this is what gets captured)
            <select
              value={focusedWindowId ?? ""}
              onChange={(e) => {
                setFrameUrl(null);
                setFrameRedacted(false);
                setFocusedWindowId(e.target.value || null);
              }}
              style={{ background: "#18181b", color: "#fafafa", border: "1px solid #27272a", borderRadius: 6, padding: "6px 10px", fontSize: 12, maxWidth: 420 }}
            >
              <option value="">Choose a window</option>
              {windows.filter((w) => w.allowlisted).map((w) => (
                <option key={w.id} value={w.id}>{w.label}</option>
              ))}
            </select>
          </label>
        )}
        <RedactionPreviewMonitor
          lines={masked}
          frozen={frozen}
          frameUrl={frameUrl}
          frameError={frameError}
          frameRedacted={frameRedacted}
          frameBoxes={frameBoxes}
        />
        </div>
        <div style={{ width: 320, flexShrink: 0, display: "grid", gap: 16 }}>
          <AllowlistPanel windows={windows} source={windowSource} onToggle={toggle} />
          <TelemetryPanel frozen={frozen} />
        </div>
      </div>
      {publishError && <p style={{ color: "#ef4444", fontSize: 12, margin: 0 }}>Publish failed: {publishError}</p>}
      <canvas ref={publishCanvas} style={{ display: "none" }} />
      <p style={{ color: "#52525b", fontSize: 11 }}>
        Window list: {windowSource === "native" ? "live via ScreenCaptureKit" : "demo (run via tauri dev for real windows)"}.
        {frameUrl ? " Preview: live window capture (~1 fps), OCR-redacted before display. LiveKit publish lands next." : " Frame preview is simulated unless a focused window is captured."}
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
const btnPrimary: React.CSSProperties = { fontSize: 12, padding: "6px 12px", borderRadius: 8, border: "none", background: "#10b981", color: "#000", cursor: "pointer", fontWeight: 700 };
const pillLive: React.CSSProperties = { color: "#ef4444", borderColor: "#ef444466", background: "#ef44441a" };
