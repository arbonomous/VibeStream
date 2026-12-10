import { useEffect, useRef, useState } from "react";
import { RedactionPreviewMonitor } from "./components/RedactionPreviewMonitor";
import { AllowlistPanel, type AllowWindow } from "./components/AllowlistPanel";
import { MicrophoneSharing } from "./components/MicrophoneSharing";
import { AudioSharing } from "./components/AudioSharing";
import { FocusGuard } from "./components/FocusGuard";
import { Recording } from "./components/Recording";
import { WorkspaceSharing } from "./components/WorkspaceSharing";
import { Suggestions } from "./components/Suggestions";
import { TelemetryPanel } from "./components/TelemetryPanel";
import { mockScreen, processLines, DEMO_WINDOWS } from "./lib/pipeline";
import {
  fetchWindows,
  getShieldStatus,
  pushAllowlist,
  captureFrame,
  isTauri,
  startPublish,
  stopPublish,
  publishStatus,
  setPanic,
  showPrivacyFixture,
  type PublishStatus,
} from "./lib/tauri";

const DEMO = DEMO_WINDOWS.map(({ id, label, allowlisted }) => ({
  id,
  label,
  allowlisted,
}));
const styles = {
  bg: "#18181b",
  edge: "#3f3f46",
  text: "#e4e4e7",
  dim: "#a1a1aa",
  green: "#34d399",
  red: "#fca5a5",
};
const button: React.CSSProperties = {
  border: `1px solid ${styles.edge}`,
  borderRadius: 8,
  background: styles.bg,
  color: styles.text,
  padding: "8px 12px",
};

export function App() {
  const [windows, setWindows] = useState<AllowWindow[]>(isTauri ? [] : DEMO);
  const [windowId, setWindow] = useState("");
  const [slug, setSlug] = useState("frostridge-live");
  const [status, setStatus] = useState<PublishStatus>("stopped");
  const [busy, setBusy] = useState(false);
  const [frozen, setFrozen] = useState(false);
  const [globalPanicReady, setGlobalPanicReady] = useState(false);
  const [focusGuard, setFocusGuard] = useState(false);
  const [frame, setFrame] = useState<{
    url: string;
    boxes: number;
    id: string;
  }>();
  const [error, setError] = useState("");
  const [frameError, setFrameError] = useState("");
  const [inject, setInject] = useState(true);
  const started = useRef(0);
  const active = status === "live" || status === "starting";
  const selected = windows.find((w) => w.id === windowId && w.allowlisted);

  useEffect(() => {
    if (!isTauri) return;
    let dead = false;
    let timer: ReturnType<typeof setTimeout>;
    async function poll() {
      try {
        const [list, state, shield] = await Promise.all([
          fetchWindows(),
          publishStatus(),
          getShieldStatus(),
        ]);
        if (dead) return;
        setGlobalPanicReady(shield.global_panic_ready);
        setFocusGuard(shield.focus_guard_enabled);
        setFrozen(shield.frozen);
        if (shield.frozen) setFrame(undefined);
        setWindows(
          list.windows.map((w) => ({
            id: w.id,
            label: `${w.app} · ${w.title}`,
            allowlisted: w.allowlisted,
          })),
        );
        if (state === "starting" && Date.now() - started.current > 18_000) {
          await stopPublish();
          if (!dead) {
            setStatus("failed");
            setError(
              "Video did not start. Check Screen Recording permission, OCR, and the local services.",
            );
          }
        } else {
          setStatus(state);
          if (state === "failed")
            setError(
              "The video helper disconnected. Check LiveKit and the telemetry service, then try again.",
            );
        }
      } catch (e) {
        if (!dead) setError(String(e));
      } finally {
        if (!dead) timer = setTimeout(poll, 850);
      }
    }
    poll();
    return () => {
      dead = true;
      clearTimeout(timer);
    };
  }, []);

  const allowed = !!selected;
  useEffect(() => {
    if (!isTauri || !allowed || frozen || active) return;
    let dead = false;
    let timer: ReturnType<typeof setTimeout>;
    async function tick() {
      try {
        const next = await captureFrame(windowId);
        if (!dead && next.redacted) {
          setFrame({
            url: `data:image/png;base64,${next.png_base64}`,
            boxes: next.boxes,
            id: windowId,
          });
          setFrameError("");
        }
      } catch (e) {
        if (!dead) {
          setFrame(undefined);
          setFrameError(String(e));
        }
      } finally {
        if (!dead) timer = setTimeout(tick, 1000);
      }
    }
    tick();
    return () => {
      dead = true;
      clearTimeout(timer);
    };
  }, [windowId, allowed, frozen, active]);

  useEffect(() => {
    if (!isTauri || !windowId || allowed) return;
    setWindow("");
    setFrame(undefined);
    if (active) stopPublish().catch((e) => setError(String(e)));
  }, [windowId, allowed, active]);

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (
        (event.metaKey || event.ctrlKey) &&
        event.shiftKey &&
        event.key.toLowerCase() === "x"
      ) {
        event.preventDefault();
        if (isTauri) {
          setFrozen(true);
          setFrame(undefined);
          setPanic(true).catch((e) => setError(String(e)));
        }
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  async function toggle(id: string) {
    if (busy) return;
    const next = windows.map((entry) =>
      entry.id === id ? { ...entry, allowlisted: !entry.allowlisted } : entry,
    );
    if (isTauri) {
      setBusy(true);
      try {
        await pushAllowlist(next.filter((w) => w.allowlisted).map((w) => w.id));
      } catch (e) {
        setError(String(e));
        return;
      } finally {
        setBusy(false);
      }
    }
    setWindows(next);
  }

  const roomValid = /^[a-z0-9][a-z0-9-]{0,63}$/.test(slug);
  const preview = allowed && !frozen && frame?.id === windowId;
  const block = !isTauri
    ? "Browser preview only. Open the macOS app to broadcast."
    : frozen
      ? "Panic stop is on. Clear it before starting a new broadcast."
      : !globalPanicReady
        ? "Global panic shortcut is unavailable; broadcasting is blocked."
        : !roomValid
          ? "Use lowercase letters, numbers or hyphens in the room name."
          : !allowed
            ? "Allow one window, then select it to preview."
            : !preview
              ? "Wait for a scanned preview frame before going live."
              : "";

  async function broadcast() {
    if (busy || (!active && block)) return;
    setBusy(true);
    setError("");
    try {
      if (active) {
        await stopPublish();
        setStatus("stopped");
      } else {
        started.current = Date.now();
        await startPublish(windowId, slug);
        setStatus("starting");
      }
    } catch (e) {
      setError(String(e));
    } finally {
      setBusy(false);
    }
  }

  async function panic() {
    const next = !frozen;
    if (next) {
      setFrozen(true);
      setFrame(undefined);
    }
    if (isTauri) {
      try {
        await setPanic(next);
      } catch (e) {
        setError(String(e));
        return;
      }
    }
    setFrozen(next);
    if (next) setStatus("stopped");
  }

  return (
    <main
      style={{
        maxWidth: 1280,
        margin: "0 auto",
        padding: 24,
        display: "grid",
        gap: 16,
      }}
    >
      <header
        style={{
          display: "flex",
          alignItems: "center",
          gap: 12,
          flexWrap: "wrap",
        }}
      >
        <span
          aria-hidden
          style={{
            background: styles.green,
            color: "#000",
            padding: "4px 10px",
            borderRadius: 8,
          }}
        >
          ⌁
        </span>
        <h1 style={{ margin: 0, fontSize: 20 }}>VibeStream Broadcaster</h1>
        <strong
          role="status"
          style={{
            color: frozen || status === "live" ? styles.red : styles.dim,
            fontSize: 13,
          }}
        >
          {frozen
            ? "Panic stop"
            : status === "live"
              ? `LIVE · ${slug}`
              : status === "starting"
                ? "Connecting…"
                : isTauri
                  ? "Offline"
                  : "Browser preview"}
        </strong>
        <div style={{ marginLeft: "auto", display: "flex", gap: 8 }}>
          {isTauri && (
            <button
              disabled={active || busy}
              style={button}
              onClick={() =>
                void showPrivacyFixture().catch((error) =>
                  setError(String(error)),
                )
              }
            >
              Open synthetic test
            </button>
          )}
          {!isTauri && (
            <button style={button} onClick={() => setInject(!inject)}>
              {inject ? "Remove sample keys" : "Show sample keys"}
            </button>
          )}
          <button style={{ ...button, color: styles.red }} onClick={panic}>
            {frozen ? "Clear panic stop" : "Panic stop"}
          </button>
          <button
            style={{ ...button, color: active ? styles.red : styles.green }}
            disabled={busy || (!active && !!block)}
            onClick={broadcast}
          >
            {active ? "Stop stream" : "Go live"}
          </button>
        </div>
      </header>
      {error && (
        <p role="alert" style={{ color: styles.red, margin: 0 }}>
          {error}
        </p>
      )}
      {!active && block && (
        <p style={{ color: styles.dim, margin: 0 }}>{block}</p>
      )}
      <div
        style={{
          display: "flex",
          flexWrap: "wrap",
          gap: 16,
          alignItems: "flex-start",
        }}
      >
        <div
          style={{ flex: "1 1 540px", minWidth: 0, display: "grid", gap: 10 }}
        >
          <div style={{ display: "flex", flexWrap: "wrap", gap: 10 }}>
            <label>
              Room{" "}
              <input
                aria-label="Room name"
                style={button}
                value={slug}
                maxLength={64}
                disabled={active || busy}
                onChange={(e) => setSlug(e.target.value)}
              />
            </label>
            {isTauri && (
              <label>
                Window{" "}
                <select
                  style={{ ...button, maxWidth: 320 }}
                  value={windowId}
                  disabled={active || busy}
                  onChange={(e) => {
                    setFrame(undefined);
                    setFrameError("");
                    setWindow(e.target.value);
                  }}
                >
                  <option value="">Select an allowed window</option>
                  {windows
                    .filter((w) => w.allowlisted)
                    .map((w) => (
                      <option key={w.id} value={w.id}>
                        {w.label}
                      </option>
                    ))}
                </select>
              </label>
            )}
          </div>
          {active ? (
            <div
              style={{
                background: "#09090b",
                border: `1px solid ${styles.edge}`,
                padding: 24,
                borderRadius: 8,
              }}
            >
              <p style={{ margin: "0 0 8px" }}>
                {status === "live"
                  ? "Broadcasting the selected window"
                  : "Starting video and room activity"}
              </p>
              <p style={{ margin: 0, color: styles.dim }}>
                Stop the stream before changing the shared window. Open the
                watch room in your browser to check the video.
              </p>
            </div>
          ) : (
            <RedactionPreviewMonitor
              lines={
                isTauri
                  ? []
                  : processLines(mockScreen("ide", inject), ["ide"], "ide")
              }
              frozen={frozen}
              frameUrl={preview ? frame.url : null}
              frameError={frameError || null}
              frameRedacted={!!preview}
              frameBoxes={preview ? frame.boxes : 0}
            />
          )}
        </div>
        <div
          style={{ flex: "0 1 335px", width: "100%", display: "grid", gap: 12 }}
        >
          <AllowlistPanel
            windows={windows}
            source={isTauri ? "native" : "demo"}
            onToggle={toggle}
          />
          <TelemetryPanel live={status === "live" && !frozen} />
          <Suggestions live={status === "live" && !frozen} />
          <WorkspaceSharing live={status === "live" && !frozen} />
          <Recording live={status === "live" && !frozen} />
          <AudioSharing live={status === "live" && !frozen} />
          <MicrophoneSharing live={status === "live" && !frozen} />
          <FocusGuard
            locked={active || busy}
            enabled={focusGuard}
            onChange={() => {
              setFrame(undefined);
              void getShieldStatus()
                .then((shield) => setFocusGuard(shield.focus_guard_enabled))
                .catch(() => {});
            }}
          />
        </div>
      </div>
      <p style={{ color: styles.dim, fontSize: 12, margin: 0 }}>
        OCR can miss sensitive text. Keep credentials and private content out of
        the window you share.
      </p>
    </main>
  );
}
