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

use serde::Serialize;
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

fn main() {
    let shield = Arc::new(ShieldState {
        frozen: AtomicBool::new(false),
        allowlist: std::sync::Mutex::new(vec!["ide".into(), "terminal".into(), "localhost".into()]),
    });

    tauri::Builder::default()
        .manage(shield)
        .invoke_handler(tauri::generate_handler![
            capture::list_windows,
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
