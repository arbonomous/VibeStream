//! Window enumeration, allowlisting and OS-level occlusion.
//!
//! Enumeration is REAL: xcap lists on-screen windows (ScreenCaptureKit on
//! macOS; macOS may prompt for Screen Recording permission to reveal window
//! titles). Capture/occlusion of non-allowlisted windows lands in the next
//! step; `AWAY_CARD` is what viewers get instead.

use serde::Serialize;

#[derive(Serialize, Clone)]
pub struct WindowInfo {
    pub id: String,
    pub title: String,
    pub app: String,
    pub allowlisted: bool,
}

/// Apps that default to allowlisted on first run (dev-tools and browsers).
const DEFAULT_ALLOW_APPS: &[&str] = &[
    "code", "cursor", "zed", "fleet", "terminal", "iterm", "warp", "wezterm",
    "chrome", "firefox", "safari", "arc", "brave", "edge",
];

/// Non-allowlisted or unfocused windows are composited over with this card
/// before encoding, never captured-then-cropped.
pub const AWAY_CARD: &str = "Private Window / Streamer Away";

/// Enumerate real on-screen windows. Returns an empty vec when the platform
/// refuses (e.g. permission not granted yet) so callers can fall back.
pub fn enumerate_native() -> Vec<WindowInfo> {
    let windows = match xcap::Window::all() {
        Ok(w) => w,
        Err(_) => return Vec::new(),
    };
    let mut out = Vec::new();
    for w in windows {
        // format! works whether the getters return String or &str.
        let title = format!("{}", w.title());
        let app = format!("{}", w.app_name());
        if title.trim().is_empty() {
            continue;
        }
        let id = format!("{}", w.id());
        out.push(WindowInfo {
            id,
            title: title.trim().chars().take(80).collect(),
            app,
            allowlisted: false, // applied by the caller from ShieldState
        });
    }
    out
}

pub fn default_allowlisted(app: &str) -> bool {
    let a = app.to_lowercase();
    DEFAULT_ALLOW_APPS.iter().any(|d| a.contains(d))
}

/// Demo windows for non-Tauri / permission-denied fallback, clearly labeled.
pub fn demo_windows() -> Vec<WindowInfo> {
    vec![
        WindowInfo { id: "ide".into(), title: "vibestream".into(), app: "Code".into(), allowlisted: true },
        WindowInfo { id: "terminal".into(), title: "pnpm dev".into(), app: "Terminal".into(), allowlisted: true },
        WindowInfo { id: "localhost".into(), title: "localhost:3000".into(), app: "Chrome".into(), allowlisted: true },
        WindowInfo { id: "passwords".into(), title: "1Password".into(), app: "1Password".into(), allowlisted: false },
        WindowInfo { id: "messages".into(), title: "Messages".into(), app: "Messages".into(), allowlisted: false },
    ]
}
