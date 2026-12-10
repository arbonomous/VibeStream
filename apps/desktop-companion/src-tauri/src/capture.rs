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
    /// False when OCR was unavailable and the frame is NOT redacted; the UI
    /// must label it and the publisher must refuse to send it.
    pub redacted: bool,
    /// Number of secret regions burned into this frame.
    pub boxes: u32,
}

struct OcrBox {
    left: u32,
    top: u32,
    width: u32,
    height: u32,
    text: String,
}

/// Word boxes from `tesseract stdin stdout tsv` (brew install tesseract).
/// Returns None when tesseract is not installed or fails.
fn ocr_words(png: &[u8]) -> Option<Vec<OcrBox>> {
    use std::io::Write;
    use std::process::{Command, Stdio};
    let mut child = Command::new("tesseract")
        .args(["stdin", "stdout", "tsv"])
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .spawn()
        .ok()?;
    child.stdin.take()?.write_all(png).ok()?;
    let out = child.wait_with_output().ok()?;
    if !out.status.success() {
        return None;
    }
    let tsv = String::from_utf8_lossy(&out.stdout);
    let mut boxes = Vec::new();
    for line in tsv.lines().skip(1) {
        let f: Vec<&str> = line.split('\t').collect();
        if f.len() < 12 || f[0] != "5" {
            continue; // level 5 = word
        }
        let text = f[11].trim();
        if text.is_empty() {
            continue;
        }
        let (Ok(left), Ok(top), Ok(width), Ok(height)) = (
            f[6].parse::<u32>(),
            f[7].parse::<u32>(),
            f[8].parse::<u32>(),
            f[9].parse::<u32>(),
        ) else {
            continue;
        };
        boxes.push(OcrBox { left, top, width, height, text: text.to_string() });
    }
    Some(boxes)
}

/// Build a second OCR view that amplifies faint text relative to its local
/// background. Normalizing polarity by background brightness also makes
/// light text on dark UI panels look like dark text on white paper. The
/// transform does not affect the frame sent to the viewer.
fn contrast_ocr_input(original: &image::RgbaImage) -> Option<Vec<u8>> {
    let (width, height) = (original.width() as usize, original.height() as usize);
    // Refuse pathological window dimensions rather than skip the extra scan.
    if width == 0 || height == 0 || width.checked_mul(height)? > 3_000_000 {
        return None;
    }
    let gray = image::DynamicImage::ImageRgba8(original.clone()).into_luma8();
    let stride = width + 1;
    let mut summed = vec![0u32; stride * (height + 1)];
    for y in 0..height {
        let mut row = 0u32;
        for x in 0..width {
            row += u32::from(gray.get_pixel(x as u32, y as u32)[0]);
            summed[(y + 1) * stride + x + 1] = summed[y * stride + x + 1] + row;
        }
    }
    let normalized = image::GrayImage::from_fn(width as u32, height as u32, |x, y| {
        let (x, y) = (x as usize, y as usize);
        let (x0, y0) = (x.saturating_sub(9), y.saturating_sub(9));
        let (x1, y1) = ((x + 10).min(width), (y + 10).min(height));
        let sum = summed[y1 * stride + x1] + summed[y0 * stride + x0]
            - summed[y0 * stride + x1] - summed[y1 * stride + x0];
        let background = sum as f32 / ((x1 - x0) * (y1 - y0)) as f32;
        let delta = f32::from(gray.get_pixel(x as u32, y as u32)[0]) - background;
        let signed = if background > 127.0 { delta } else { -delta };
        image::Luma([(255.0 + 18.0 * signed).clamp(0.0, 255.0) as u8])
    });
    let scaled = image::imageops::resize(
        &normalized, (width * 2) as u32, (height * 2) as u32,
        image::imageops::FilterType::CatmullRom,
    );
    let mut output = Cursor::new(Vec::new());
    image::DynamicImage::ImageLuma8(scaled)
        .write_to(&mut output, image::ImageFormat::Png).ok()?;
    Some(output.into_inner())
}

/// Burn an opaque rectangle from the union of the ordinary OCR pass and the
/// local-contrast OCR pass. Both must complete; an unavailable pass drops the
/// frame. Successful OCR still cannot guarantee detection of every secret.
fn burn_redactions(img: &mut image::RgbaImage, png: &[u8]) -> Option<u32> {
    let words = ocr_words(png)?;
    let contrast = contrast_ocr_input(img)?;
    let more_words = ocr_words(&contrast)?;
    let rules = crate::redact::rules();
    let (fw, fh) = (img.width(), img.height());
    let mut burned = 0u32;
    for (w, scale) in words.into_iter().map(|w| (w, 1u32))
        .chain(more_words.into_iter().map(|w| (w, 2u32))) {
        // Be conservative about common OCR errors in email-like tokens. An
        // ambiguous '@' is better over-redacted than left partially readable.
        let hit = w.text.contains('@') || rules.iter().any(|r| r.pattern.is_match(&w.text))
            || (w.text.len() >= 20 && crate::redact::shannon_entropy(&w.text) >= 4.5);
        if !hit { continue; }
        // Round right and bottom bounds outward, then cover glyph edges.
        let pad = 3;
        let x0 = (w.left / scale).saturating_sub(pad).min(fw);
        let y0 = (w.top / scale).saturating_sub(pad).min(fh);
        let x1 = w.left.saturating_add(w.width).div_ceil(scale).saturating_add(pad).min(fw);
        let y1 = w.top.saturating_add(w.height).div_ceil(scale).saturating_add(pad).min(fh);
        if x0 >= x1 || y0 >= y1 { continue; }
        for y in y0..y1 {
            for x in x0..x1 {
                img.put_pixel(x, y, image::Rgba([0, 0, 0, 255]));
            }
        }
        burned += 1;
    }
    Some(burned)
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
    // Zero-leak order: OCR + burn boxes BEFORE the frame goes anywhere.
    let (redacted, boxes) = match burn_redactions(&mut work, cur.get_ref()) {
        Some(0) => (true, 0),
        Some(n) => {
            // Boxes burned: re-encode so the payload carries the masked frame.
            cur = Cursor::new(Vec::new());
            image::DynamicImage::ImageRgba8(work.clone())
                .write_to(&mut cur, image::ImageFormat::Png)
                .map_err(|e| format!("png re-encode: {:?}", e))?;
            (true, n)
        }
        None => (false, 0),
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
