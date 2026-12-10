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
    pub private_card: bool,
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
        private_card: false,
    })
}

/// Do not capture any pixels when the selected editor window is not focused.
pub fn window_is_focused(id: &str) -> bool {
    #[cfg(target_os = "linux")]
    let active = linux_active_window();
    xcap::Window::all().is_ok_and(|windows| {
        windows
            .into_iter()
            .find(|w| {
                #[cfg(target_os = "linux")]
                let focused = active == Some(w.id());
                #[cfg(not(target_os = "linux"))]
                let focused = w.is_focused();
                focused && !w.is_minimized() && !w.title().trim().is_empty()
            })
            .is_some_and(|w| window_key(&w) == id)
    })
}
#[cfg(target_os = "linux")]
fn linux_active_window() -> Option<u32> {
    // xcap 0.3 compares this window ID with a process ID on X11.
    use xcb::x;
    let (connection, screen) = xcb::Connection::connect(None).ok()?;
    let root = connection.get_setup().roots().nth(screen as usize)?.root();
    let cookie = connection.send_request(&x::InternAtom {
        only_if_exists: true,
        name: b"_NET_ACTIVE_WINDOW",
    });
    let property = connection.wait_for_reply(cookie).ok()?.atom();
    let cookie = connection.send_request(&x::GetProperty {
        delete: false,
        window: root,
        property,
        r#type: x::ATOM_WINDOW,
        long_offset: 0,
        long_length: 1,
    });
    let result = connection.wait_for_reply(cookie).ok()?;
    if result.format() != 32 {
        return None;
    }
    result.value::<u32>().first().copied().filter(|id| *id != 0)
}
/// A locally generated dark card, never a blurred copy of the private pixels.
pub fn privacy_card(id: &str) -> Result<FramePayload, String> {
    use base64::Engine as _;
    let png = include_bytes!("../assets/privacy-card.png");
    Ok(FramePayload {
        window_id: id.into(),
        png_base64: base64::engine::general_purpose::STANDARD.encode(png),
        width: 640,
        height: 360,
        redacted: true,
        boxes: 0,
        private_card: true,
    })
}
