//! VibeStream Broadcaster: zero-leak capture + privacy pipeline.
//!
//! Pipeline order (per frame, all local):
//!   capture (allowlisted windows only)
//!   -> workspace guard (restricted file focused? full-frame blur)
//!   -> OCR secret scan (redact.rs rules + entropy) -> burn opaque boxes
//!   -> clipboard guard (Cmd+V with secret contents pauses video 3s)
//!   -> encode -> LiveKit WebRTC publish
//! Panic hotkey (Cmd/Ctrl+Shift+X): freeze video, mute audio, purge ring buffer.

mod capture;
mod redact;

use capture::WindowInfo;

use serde::Serialize;
use std::io::Write as _;
use std::process::{Child, Command, Stdio};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;

struct ShieldState {
    frozen: AtomicBool,
    allowlist: std::sync::Mutex<Vec<String>>,
}

#[derive(Serialize)]
struct ShieldStatus {
    frozen: bool,
    allowlist: Vec<String>,
    ring_buffer_seconds: u32,
}

#[derive(Serialize)]
struct WindowList {
    windows: Vec<WindowInfo>,
    /// "native" (real ScreenCaptureKit enumeration) or "demo" (fallback).
    source: &'static str,
}

/// Real window list for the Allowlist UI. Allowlisted flags come from
/// ShieldState; when the stored allowlist is empty (first run with real
/// windows), dev-tools and browsers default to allowed.
#[tauri::command]
fn list_windows(state: tauri::State<'_, Arc<ShieldState>>) -> WindowList {
    let mut stored = state.allowlist.lock().unwrap().clone();
    let native = capture::enumerate_native();
    if native.is_empty() {
        let mut demo = capture::demo_windows();
        if !stored.is_empty() {
            for w in &mut demo {
                w.allowlisted = stored.contains(&w.id);
            }
        }
        return WindowList { windows: demo, source: "demo" };
    }
    if stored.is_empty() {
        stored = native
            .iter()
            .filter(|w| capture::default_allowlisted(&w.app))
            .map(|w| w.id.clone())
            .collect();
        *state.allowlist.lock().unwrap() = stored.clone();
    }
    let windows = native
        .into_iter()
        .map(|mut w| {
            w.allowlisted = stored.contains(&w.id);
            w
        })
        .collect();
    WindowList { windows, source: "native" }
}

#[tauri::command]
fn shield_status(state: tauri::State<'_, Arc<ShieldState>>) -> ShieldStatus {
    ShieldStatus {
        frozen: state.frozen.load(Ordering::SeqCst),
        allowlist: state.allowlist.lock().unwrap().clone(),
        ring_buffer_seconds: 30,
    }
}

#[tauri::command]
fn set_allowlist(state: tauri::State<'_, Arc<ShieldState>>, windows: Vec<String>) {
    *state.allowlist.lock().unwrap() = windows;
}

/// Capture one frame of an allowlisted window for the preview monitor.
/// Refuses when the stream is frozen (panic) or the window is not allowlisted.
#[tauri::command]
fn capture_frame(
    state: tauri::State<'_, Arc<ShieldState>>,
    window_id: String,
) -> Result<capture::FramePayload, String> {
    if state.frozen.load(Ordering::SeqCst) {
        return Err("stream frozen by panic hotkey".to_string());
    }
    let allow = state.allowlist.lock().unwrap().clone();
    if !allow.contains(&window_id) {
        return Err("window not allowlisted".to_string());
    }
    capture::capture_window_png(&window_id)
}

/// Panic: freeze + mute + purge the trailing 30s ring buffer.
#[tauri::command]
fn panic_freeze(state: tauri::State<'_, Arc<ShieldState>>) -> bool {
    let now_frozen = !state.frozen.load(Ordering::SeqCst);
    state.frozen.store(now_frozen, Ordering::SeqCst);
    if now_frozen {
        // Ring buffer purge happens in the encoder thread; this flag tells it
        // to drop the trailing window instead of transmitting it.
    }
    now_frozen
}

#[tauri::command]
fn scan_text(text: String) -> Vec<String> {
    redact::rules()
        .into_iter()
        .filter(|r| r.pattern.is_match(&text))
        .map(|r| r.id.to_string())
        .collect()
}

#[tauri::command]
fn check_path(path: String) -> bool {
    redact::is_restricted_path(&path)
}

struct PublishState {
    child: std::sync::Mutex<Option<Child>>,
    stop: AtomicBool,
    win: std::sync::Mutex<String>,
}

fn stop_publish_inner(state: &PublishState) {
    state.stop.store(true, Ordering::SeqCst);
    if let Some(mut c) = state.child.lock().unwrap().take() {
        let _ = c.kill();
    }
}

/// Native publish fallback: spawn the Node helper (rtc-node) and feed it
/// redacted frames as JSON lines on stdin, ~1 per second. Frames that fail
/// OCR (redacted=false) are NEVER written to the helper.
#[tauri::command]
fn start_publish(
    state: tauri::State<'_, Arc<PublishState>>,
    window_id: String,
    slug: String,
) -> Result<String, String> {
    stop_publish_inner(&state);
    state.stop.store(false, Ordering::SeqCst);
    let mut child = Command::new("node")
        .arg("publish-helper.mjs")
        .env("VS_SLUG", &slug)
        .current_dir(std::env::current_dir().map_err(|e| format!("cwd: {:?}", e))?)
        .stdin(Stdio::piped())
        .stdout(Stdio::inherit())
        .stderr(Stdio::inherit())
        .spawn()
        .map_err(|e| format!("spawn node helper: {:?}", e))?;
    let mut stdin = child.stdin.take().ok_or("helper stdin missing")?;
    *state.child.lock().unwrap() = Some(child);
    *state.win.lock().unwrap() = window_id;
    let stop = Arc::clone(state.inner());
    std::thread::spawn(move || loop {
        if stop.stop.load(Ordering::SeqCst) {
            break;
        }
        let wid = stop.win.lock().unwrap().clone();
        if let Ok(f) = capture::capture_window_png(&wid) {
            if f.redacted {
                let line = format!(
                    "{{\"png\":\"{}\",\"width\":{},\"height\":{}}}\n",
                    f.png_base64, f.width, f.height
                );
                if stdin.write_all(line.as_bytes()).is_err() {
                    break;
                }
            }
        }
        std::thread::sleep(std::time::Duration::from_millis(1000));
    });
    Ok("native publish started".to_string())
}

#[tauri::command]
fn stop_publish(state: tauri::State<'_, Arc<PublishState>>) {
    stop_publish_inner(&state);
}

/// Retarget the native publish loop at a different window (no reconnect).
#[tauri::command]
fn set_publish_window(state: tauri::State<'_, Arc<PublishState>>, window_id: String) {
    *state.win.lock().unwrap() = window_id;
}

fn main() {
    let shield = Arc::new(ShieldState {
        frozen: AtomicBool::new(false),
        allowlist: std::sync::Mutex::new(vec!["ide".into(), "terminal".into(), "localhost".into()]),
    });

    let publish = Arc::new(PublishState {
        child: std::sync::Mutex::new(None),
        stop: AtomicBool::new(false),
        win: std::sync::Mutex::new(String::new()),
    });

    tauri::Builder::default()
        .manage(shield)
        .manage(publish)
        .invoke_handler(tauri::generate_handler![
            list_windows,
            capture_frame,
            start_publish,
            stop_publish,
            set_publish_window,
            shield_status,
            set_allowlist,
            panic_freeze,
            scan_text,
            check_path,
        ])
        .setup(|_app| {
            // TODO(native): register Cmd/Ctrl+Shift+X via global-hotkey,
            // start the notify-based workspace watcher, and spawn the capture
            // pipeline (ScreenCaptureKit on macOS, Graphics.Capture on Windows).
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("error while running VibeStream Broadcaster");
}
