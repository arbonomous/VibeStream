//! Window enumeration, allowlisting and OS-level occlusion.
//!
//! macOS: ScreenCaptureKit's SCContentFilter includes only shareable windows
//! whose layer/ownership match the allowlist; everything else never enters
//! the pixel pipeline. Windows: Graphics.Capture with an explicit item list.
//! Until a native session is started, `list_windows` returns demo windows so
//! the control UI is fully testable.

use serde::Serialize;

#[derive(Serialize, Clone)]
pub struct WindowInfo {
    pub id: String,
    pub title: String,
    pub app: String,
    pub allowlisted: bool,
}

#[tauri::command]
pub fn list_windows() -> Vec<WindowInfo> {
    // TODO(native): enumerate via ScreenCaptureKit / Graphics.Capture.
    vec![
        WindowInfo { id: "ide".into(), title: "vibestream".into(), app: "Code".into(), allowlisted: true },
        WindowInfo { id: "terminal".into(), title: "pnpm dev".into(), app: "Terminal".into(), allowlisted: true },
        WindowInfo { id: "localhost".into(), title: "localhost:3000".into(), app: "Chrome".into(), allowlisted: true },
        WindowInfo { id: "passwords".into(), title: "1Password".into(), app: "1Password".into(), allowlisted: false },
        WindowInfo { id: "messages".into(), title: "Messages".into(), app: "Messages".into(), allowlisted: false },
    ]
}

/// Non-allowlisted or unfocused windows are composited over with this card
/// before encoding, never captured-then-cropped.
pub const AWAY_CARD: &str = "Private Window / Streamer Away";
