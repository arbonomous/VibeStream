import { invoke } from "@tauri-apps/api/core";

export interface NativeWindowInfo {
  id: string;
  title: string;
  app: string;
  allowlisted: boolean;
}

interface WindowList {
  windows: NativeWindowInfo[];
  source: "native" | "demo";
}

export const isTauri =
  typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;

/** Real windows via ScreenCaptureKit when inside Tauri; null in plain browser. */
export async function fetchWindows(): Promise<WindowList | null> {
  if (!isTauri) return null;
  try {
    return await invoke<WindowList>("list_windows");
  } catch {
    return null;
  }
}

/** Persist the allowlist into ShieldState (no-op outside Tauri). */
export async function pushAllowlist(ids: string[]): Promise<void> {
  if (!isTauri) return;
  try {
    await invoke("set_allowlist", { windows: ids });
  } catch {
    /* keep UI state anyway */
  }
}

export interface FramePayload {
  window_id: string;
  png_base64: string;
  width: number;
  height: number;
  /** false = OCR unavailable, frame is NOT redacted (never publish). */
  redacted: boolean;
  boxes: number;
}

/** Capture one frame of an allowlisted window (null outside Tauri). */
export async function captureFrame(windowId: string): Promise<FramePayload> {
  return await invoke<FramePayload>("capture_frame", { windowId });
}

/** Native publish via Node helper spawned by Rust (WKWebView fallback). */
export async function startPublishNative(windowId: string, slug: string): Promise<string> {
  return await invoke<string>("start_publish", { windowId, slug });
}
export async function stopPublishNative(): Promise<void> {
  await invoke("stop_publish");
}
export async function setPublishWindowNative(windowId: string): Promise<void> {
  await invoke("set_publish_window", { windowId });
}
