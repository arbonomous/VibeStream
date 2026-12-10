//! Enumerate and capture individual windows. Raw pixels stay in this module.

use serde::Serialize;

#[derive(Serialize, Clone)]
pub struct WindowInfo {
    pub id: String,
    pub title: String,
    pub app: String,
    pub allowlisted: bool,
}

/// Enumerate real on-screen windows. Returns an empty vec when the platform
/// refuses capture (for example when Screen Recording is not granted).
pub fn enumerate_native() -> Vec<WindowInfo> {
    let windows = match xcap::Window::all() {
        Ok(w) => w,
        Err(_) => return Vec::new(),
    };
    let mut out = Vec::new();
    for w in windows {
        let title = w.title();
        let app = w.app_name().to_owned();
        if title.trim().is_empty() || w.is_minimized() {
            continue;
        }
        let id = window_key(&w);
        out.push(WindowInfo {
            id,
            title: title.trim().chars().take(80).collect(),
            app,
            allowlisted: false, // applied by the caller from ShieldState
        });
    }
    out
}

// Pair the OS window ID with its owning process. A newly opened app must
// never inherit a stale allowlist entry just because the OS reuses an ID.
fn window_key(window: &xcap::Window) -> String {
    format!("{}:{}", window.pid(), window.id())
}

use std::io::Cursor;

#[derive(Serialize)]
pub struct FramePayload {
    pub window_id: String,
    pub png_base64: String,
    pub width: u32,
    pub height: u32,
    /// True only after both OCR passes complete. OCR failures return Err.
    pub redacted: bool,
    /// Number of secret regions burned into this frame.
    pub boxes: u32,
}

/// Capture one frame of a window by id and return it as a downscaled PNG
/// (max 1280px wide). OCR masking completes here before any pixels return.
pub fn capture_window_png(window_id: &str) -> Result<FramePayload, String> {
    let windows = xcap::Window::all().map_err(|e| format!("enumerate: {:?}", e))?;
    let target = windows
        .into_iter()
        .find(|w| !w.is_minimized() && window_key(w) == window_id)
        .ok_or_else(|| "window no longer exists".to_string())?;
    let img = target
        .capture_image()
        .map_err(|e| format!("capture: {:?}", e))?;
    let (width, height) = (img.width(), img.height());
    let raw = img.into_raw();
    let rgba = image::RgbaImage::from_raw(width, height, raw).ok_or("invalid pixel buffer")?;
    // Downscale FIRST (1280px keeps text legible for OCR while keeping
    // tesseract fast), then one PNG encode reused for OCR and display.
    const WORK_WIDTH: u32 = 1280;
    let mut work = if width > WORK_WIDTH {
        image::DynamicImage::ImageRgba8(rgba)
            .thumbnail(WORK_WIDTH, WORK_WIDTH * height / width.max(1))
            .into_rgba8()
    } else {
        rgba
    };
    let mut cur = Cursor::new(Vec::new());
    image::DynamicImage::ImageRgba8(work.clone())
        .write_to(&mut cur, image::ImageFormat::Png)
        .map_err(|e| format!("png encode: {:?}", e))?;
    // Run OCR and burn detected regions before returning a frame.
    let (redacted, boxes) = match crate::ocr::burn_redactions(&mut work, cur.get_ref()) {
        Some(0) => (true, 0),
        Some(n) => {
            // Boxes burned: re-encode so the payload carries the masked frame.
            cur = Cursor::new(Vec::new());
            image::DynamicImage::ImageRgba8(work.clone())
                .write_to(&mut cur, image::ImageFormat::Png)
                .map_err(|e| format!("png re-encode: {:?}", e))?;
            (true, n)
        }
        None => return Err("OCR unavailable; frame was held back".into()),
    };
    let (tw, th) = (work.width(), work.height());
    use base64::Engine as _;
    Ok(FramePayload {
        window_id: window_id.to_string(),
        png_base64: base64::engine::general_purpose::STANDARD.encode(cur.into_inner()),
        width: tw,
        height: th,
        redacted,
        boxes,
    })
}
