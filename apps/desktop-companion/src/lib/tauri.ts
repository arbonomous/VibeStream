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
interface FramePayload {
  window_id: string;
  png_base64: string;
  redacted: boolean;
  boxes: number;
}
export type PublishStatus = "stopped" | "starting" | "live" | "failed";
export const isTauri =
  typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
export const getShieldStatus = () =>
  invoke<{
    frozen: boolean;
    global_panic_ready: boolean;
    focus_guard_enabled: boolean;
  }>("shield_status");
export const fetchWindows = () => invoke<WindowList>("list_windows");
export const pushAllowlist = (windows: string[]) =>
  invoke<void>("set_allowlist", { windows });
export const captureFrame = (windowId: string) =>
  invoke<FramePayload>("capture_frame", { windowId });
export const startPublish = (windowId: string, slug: string) =>
  invoke<void>("start_publish", { windowId, slug });
export const stopPublish = () => invoke<void>("stop_publish");
export const publishStatus = () => invoke<PublishStatus>("publish_status");
export const setPanic = (frozen: boolean) =>
  invoke<void>("set_panic", { frozen });
export const sendTelemetry = (channel: string, payload: unknown) =>
  invoke<void>("send_telemetry", { channel, payload });

export type Suggestion = {
  id: string;
  text: string;
  votes: number;
  accepted?: boolean;
};
export const roomSuggestions = () => invoke<Suggestion[]>("room_suggestions");

export const workspaceStatus = () => invoke<string>("workspace_status");

export const recordingStatus = () => invoke<string>("recording_status");

export const applyFocusGuard = (path: string) =>
  invoke<void>("set_focus_guard", { path });

export const showPrivacyFixture = () => invoke<void>("show_privacy_fixture");

export const microphoneActive = () => invoke<boolean>("microphone_active");

export const experimentalMicrophoneEnabled = () =>
  invoke<boolean>("experimental_microphone_enabled");
