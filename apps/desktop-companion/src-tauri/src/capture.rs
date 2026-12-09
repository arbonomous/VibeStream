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

use std::io::Cursor;

#[derive(Serialize)]
pub struct FramePayload {
    pub window_id: String,
    pub png_base64: String,
    pub width: u32,
    pub height: u32,
}

/// Capture one frame of a window by id and return it as a downscaled PNG
/// (max 960px wide) for the preview monitor. Redaction boxes are burned in
/// by the caller in the next step before anything is published.
pub fn capture_window_png(window_id: &str) -> Result<FramePayload, String> {
    let windows = xcap::Window::all().map_err(|e| format!("enumerate: {:?}", e))?;
    let target = windows
        .into_iter()
        .find(|w| format!("{}", w.id()) == window_id)
        .ok_or_else(|| "window no longer exists".to_string())?;
    let img = target
        .capture_image()
        .map_err(|e| format!("capture: {:?}", e))?;
    let (width, height) = (img.width(), img.height());
    let raw = img.into_raw();
    let rgba = image::RgbaImage::from_raw(width, height, raw).ok_or("invalid pixel buffer")?;
    let dynimg = image::DynamicImage::ImageRgba8(rgba);
    let thumb = if width > 960 {
        dynimg.thumbnail(960, 960 * height / width.max(1))
    } else {
        dynimg
    };
    let (tw, th) = (thumb.width(), thumb.height());
    let mut cur = Cursor::new(Vec::new());
    thumb
        .write_to(&mut cur, image::ImageFormat::Png)
        .map_err(|e| format!("png encode: {:?}", e))?;
    use base64::Engine as _;
    Ok(FramePayload {
        window_id: window_id.to_string(),
        png_base64: base64::engine::general_purpose::STANDARD.encode(cur.into_inner()),
        width: tw,
        height: th,
    })
}
