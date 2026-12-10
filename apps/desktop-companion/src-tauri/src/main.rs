mod capture;
mod focus_guard;
mod guarded_capture;
use guarded_capture::guarded_capture;
mod ocr;
mod redact;

use capture::WindowInfo;

use serde::Serialize;
use std::io::Write as _;
use std::process::{Child, Command, Stdio};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use tauri::{AppHandle, Manager};
#[cfg(any(target_os = "macos", target_os = "windows", target_os = "linux"))]
use tauri_plugin_global_shortcut::{GlobalShortcutExt, ShortcutState};

struct ShieldState {
    frozen: AtomicBool,
    allowlist: std::sync::Mutex<Vec<String>>,
    global_panic_ready: AtomicBool,
    focus_guard: std::sync::Mutex<Option<focus_guard::FocusGuard>>,
}

#[derive(Serialize)]
struct ShieldStatus {
    frozen: bool,
    allowlist: Vec<String>,
    global_panic_ready: bool,
    focus_guard_enabled: bool,
}

#[derive(Serialize)]
struct WindowList {
    windows: Vec<WindowInfo>,
    /// The desktop app lists native windows only.
    source: &'static str,
}

/// No window is allowed before it is explicitly selected by the broadcaster.
#[tauri::command]
fn list_windows(state: tauri::State<'_, Arc<ShieldState>>) -> WindowList {
    let stored = state.allowlist.lock().unwrap().clone();
    let native = capture::enumerate_native();
    let windows = native
        .into_iter()
        .map(|mut w| {
            w.allowlisted = stored.contains(&w.id);
            w
        })
        .collect();
    WindowList {
        windows,
        source: "native",
    }
}

#[tauri::command]
fn shield_status(state: tauri::State<'_, Arc<ShieldState>>) -> ShieldStatus {
    ShieldStatus {
        frozen: state.frozen.load(Ordering::SeqCst),
        allowlist: state.allowlist.lock().unwrap().clone(),
        global_panic_ready: state.global_panic_ready.load(Ordering::SeqCst),
        focus_guard_enabled: state.focus_guard.lock().unwrap().is_some(),
    }
}

#[tauri::command]
fn set_allowlist(
    shield: tauri::State<'_, Arc<ShieldState>>,
    state: tauri::State<'_, Arc<PublishState>>,
    windows: Vec<String>,
) {
    let mut session = state.session.lock().unwrap();
    if session
        .as_ref()
        .is_some_and(|s| !windows.contains(&s.window_id))
    {
        session.take();
    }
    *shield.allowlist.lock().unwrap() = windows;
}

#[tauri::command]
fn set_focus_guard(
    shield: tauri::State<'_, Arc<ShieldState>>,
    state: tauri::State<'_, Arc<PublishState>>,
    path: String,
) -> Result<(), String> {
    let session = state.session.lock().unwrap();
    if session.is_some() {
        return Err("Stop the broadcast before changing Focus Guard".into());
    }
    let guard = if path.is_empty() {
        None
    } else {
        Some(
            focus_guard::FocusGuard::new(&path)
                .ok_or("Start the editor Focus Guard and choose its live local focus.json")?,
        )
    };
    *shield.focus_guard.lock().unwrap() = guard;
    Ok(())
}

/// Capture one frame of an allowlisted window for the preview monitor.
/// Refuses when the stream is frozen (panic) or the window is not allowlisted.
#[tauri::command]
async fn capture_frame(
    state: tauri::State<'_, Arc<ShieldState>>,
    window_id: String,
) -> Result<capture::FramePayload, String> {
    let shield = Arc::clone(state.inner());
    tauri::async_runtime::spawn_blocking(move || {
        let allowed = || {
            !shield.frozen.load(Ordering::SeqCst)
                && shield.allowlist.lock().unwrap().contains(&window_id)
        };
        if !allowed() {
            return Err("Allow this window and clear panic before capturing".into());
        }
        let guard = shield.focus_guard.lock().unwrap().clone();
        let frame = guarded_capture(&window_id, guard.as_ref())?;
        if !allowed() {
            return Err("Preview stopped before its scan finished".into());
        }
        Ok(frame)
    })
    .await
    .map_err(|e| format!("Capture worker: {e}"))?
}

/// Panic stops the publisher immediately. Clearing panic never starts it again.
#[tauri::command]
fn set_panic(
    shield: tauri::State<'_, Arc<ShieldState>>,
    state: tauri::State<'_, Arc<PublishState>>,
    frozen: bool,
) {
    shield.frozen.store(frozen, Ordering::SeqCst);
    if frozen {
        stop_publish_inner(&state);
    }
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
    session: std::sync::Mutex<Option<Session>>,
}

struct Session {
    child: Child,
    stop: Arc<AtomicBool>,
    window_id: String,
    input: Arc<std::sync::Mutex<std::process::ChildStdin>>,
    ready: Arc<AtomicBool>,
    suggestions: Arc<std::sync::Mutex<serde_json::Value>>,
    workspace: Arc<std::sync::Mutex<String>>,
    recording: Arc<std::sync::Mutex<String>>,
    microphone: Arc<AtomicBool>,
}

impl Drop for Session {
    fn drop(&mut self) {
        self.stop.store(true, Ordering::SeqCst);
        let _ = self.child.kill();
        let _ = self.child.wait();
    }
}

fn stop_publish_inner(state: &PublishState) {
    state.session.lock().unwrap().take();
}

#[tauri::command]
fn start_publish(
    app: AppHandle,
    state: tauri::State<'_, Arc<PublishState>>,
    shield: tauri::State<'_, Arc<ShieldState>>,
    window_id: String,
    slug: String,
) -> Result<(), String> {
    use std::io::{BufRead, BufReader};
    if !regex::Regex::new(r"^[a-z0-9][a-z0-9-]{0,63}$")
        .unwrap()
        .is_match(&slug)
    {
        return Err("Invalid room slug".into());
    }
    let mut slot = state.session.lock().unwrap();
    if !shield.global_panic_ready.load(Ordering::SeqCst) {
        return Err("The operating system did not register the global panic shortcut. Live video is blocked.".into());
    }
    if shield.frozen.load(Ordering::SeqCst)
        || !shield.allowlist.lock().unwrap().contains(&window_id)
    {
        return Err("Choose an allowed window and clear panic first".into());
    }
    slot.take();
    let dev = std::path::PathBuf::from(env!("CARGO_MANIFEST_DIR"));
    let bundled = app
        .path()
        .resource_dir()
        .map_err(|e| e.to_string())?
        .join("runtime");
    let (node, helper) = if bundled.join("publish-helper.mjs").is_file() {
        (bundled.join("node"), bundled.join("publish-helper.mjs"))
    } else if cfg!(debug_assertions) {
        ("node".into(), dev.join("publish-helper.mjs"))
    } else {
        return Err("Broadcaster runtime is missing. Reinstall the app.".into());
    };
    let mut child = Command::new(node)
        .arg(helper)
        .env(
            "PATH",
            format!(
                "/opt/homebrew/bin:/usr/local/bin:{}",
                std::env::var("PATH").unwrap_or_default()
            ),
        )
        .env("VS_SLUG", &slug)
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::inherit())
        .spawn()
        .map_err(|e| format!("Could not start the video helper: {e}"))?;
    let input = Arc::new(std::sync::Mutex::new(
        child.stdin.take().ok_or("Video helper input missing")?,
    ));
    let output = child.stdout.take().ok_or("Video helper output missing")?;
    let ready = Arc::new(AtomicBool::new(false));
    let reader_ready = ready.clone();
    let suggestions = Arc::new(std::sync::Mutex::new(serde_json::json!([])));
    let reader_suggestions = suggestions.clone();
    let workspace = Arc::new(std::sync::Mutex::new(String::from("off")));
    let reader_workspace = workspace.clone();
    let recording = Arc::new(std::sync::Mutex::new(String::from("off")));
    let reader_recording = recording.clone();
    let microphone = Arc::new(AtomicBool::new(false));
    let reader_microphone = microphone.clone();
    std::thread::spawn(move || {
        for line in BufReader::new(output).lines().map_while(Result::ok) {
            if line == "VIDEO_READY" {
                reader_ready.store(true, Ordering::SeqCst);
            } else if let Some(status) = line.strip_prefix("MIC ") {
                reader_microphone.store(status == "active", Ordering::SeqCst);
            } else if let Some(status) = line.strip_prefix("RECORDING ") {
                if matches!(status, "active" | "finalizing" | "saved" | "failed") {
                    *reader_recording.lock().unwrap() = status.to_string();
                }
            } else if let Some(status) = line.strip_prefix("SIDECAR ") {
                if matches!(status, "active" | "off" | "rejected" | "starting") {
                    *reader_workspace.lock().unwrap() = status.to_string();
                }
            } else if let Some(data) = line.strip_prefix("SUGGESTIONS ") {
                if let Ok(value) = serde_json::from_str::<serde_json::Value>(data) {
                    if value.is_array() {
                        *reader_suggestions.lock().unwrap() = value;
                    }
                }
            }
        }
        reader_ready.store(false, Ordering::SeqCst);
    });
    let stop = Arc::new(AtomicBool::new(false));
    *slot = Some(Session {
        child,
        stop: stop.clone(),
        window_id: window_id.clone(),
        input: input.clone(),
        ready,
        suggestions,
        workspace,
        recording,
        microphone,
    });
    let guard = shield.focus_guard.lock().unwrap().clone();
    let shield = Arc::clone(shield.inner());
    std::thread::spawn(move || {
        let allowed = || {
            !stop.load(Ordering::SeqCst)
                && !shield.frozen.load(Ordering::SeqCst)
                && shield.allowlist.lock().unwrap().contains(&window_id)
        };
        let mut failures = 0;
        while allowed() {
            if let Ok(frame) = guarded_capture(&window_id, guard.as_ref()) {
                failures = 0;
                if frame.redacted && allowed() {
                    let line = serde_json::json!({"png": frame.png_base64,"privateCard":frame.private_card}).to_string() + "\n";
                    if let Ok(mut pipe) = input.lock() {
                        if !allowed() || pipe.write_all(line.as_bytes()).is_err() {
                            break;
                        }
                    } else {
                        break;
                    }
                }
            } else {
                failures += 1;
                if failures >= 3 {
                    break;
                }
            }
            std::thread::sleep(std::time::Duration::from_millis(750));
        }
        // Stop the helper after repeated capture or OCR failures instead of
        // leaving the previous frame marked live indefinitely.
        if !stop.swap(true, Ordering::SeqCst) {
            if let Ok(mut pipe) = input.lock() {
                let _ = pipe.write_all(b"{\"stop\":true}\n");
            }
        }
    });
    Ok(())
}

#[tauri::command]
fn publish_status(state: tauri::State<'_, Arc<PublishState>>) -> &'static str {
    let mut slot = state.session.lock().unwrap();
    let Some(session) = slot.as_mut() else {
        return "stopped";
    };
    match session.child.try_wait() {
        Ok(None) if session.ready.load(Ordering::SeqCst) => "live",
        Ok(None) => "starting",
        _ => {
            slot.take();
            "failed"
        }
    }
}

#[tauri::command]
async fn send_telemetry(
    state: tauri::State<'_, Arc<PublishState>>,
    channel: String,
    payload: serde_json::Value,
) -> Result<(), String> {
    if !matches!(
        channel.as_str(),
        "prompt"
            | "status"
            | "diff"
            | "build_succeeded"
            | "accept_coprompt"
            | "workspace_start"
            | "workspace_stop"
            | "recording_start"
            | "recording_stop"
            | "audio_start"
            | "audio_stop"
            | "microphone_start"
            | "microphone_stop"
            | "microphone_pcm"
    ) {
        return Err("Unsupported telemetry type".into());
    }
    if channel.starts_with("microphone_") && !experimental_microphone_enabled() {
        return Err("Experimental microphone is disabled".into());
    }
    let line = serde_json::json!({"channel": channel, "payload": payload}).to_string() + "\n";
    if line.len() > 12_000 {
        return Err("Telemetry is too long".into());
    }
    let input = {
        let slot = state.session.lock().unwrap();
        let session = slot
            .as_ref()
            .filter(|s| s.ready.load(Ordering::SeqCst))
            .ok_or("Video is not live")?;
        session.input.clone()
    };
    tauri::async_runtime::spawn_blocking(move || {
        let mut pipe = input.lock().map_err(|_| "Video helper unavailable")?;
        pipe.write_all(line.as_bytes())
            .map_err(|_| "Video helper disconnected".into())
    })
    .await
    .map_err(|e| format!("Telemetry worker: {e}"))?
}

#[tauri::command]
async fn show_privacy_fixture(
    app: AppHandle,
    state: tauri::State<'_, Arc<PublishState>>,
) -> Result<(), String> {
    if state.session.lock().unwrap().is_some() {
        return Err("Stop the broadcast before opening the synthetic test window".into());
    }
    if let Some(window) = app.get_webview_window("synthetic-privacy-fixture") {
        return window
            .set_focus()
            .map_err(|_| "Could not focus the synthetic window".into());
    }
    tauri::WebviewWindowBuilder::new(
        &app,
        "synthetic-privacy-fixture",
        tauri::WebviewUrl::App("privacy-test.html".into()),
    )
    .title("VibeStream Synthetic Test")
    .inner_size(690.0, 340.0)
    .focused(true)
    .build()
    .map(|_| ())
    .map_err(|_| "Could not open the synthetic test window".into())
}

#[tauri::command]
fn experimental_microphone_enabled() -> bool {
    std::env::var("VS_EXPERIMENTAL_MICROPHONE").is_ok_and(|v| v == "1")
}

#[tauri::command]
fn microphone_active(state: tauri::State<'_, Arc<PublishState>>) -> bool {
    state
        .session
        .lock()
        .unwrap()
        .as_ref()
        .is_some_and(|s| s.microphone.load(Ordering::SeqCst))
}
#[tauri::command]
fn recording_status(state: tauri::State<'_, Arc<PublishState>>) -> String {
    let slot = state.session.lock().unwrap();
    slot.as_ref()
        .map(|s| s.recording.lock().unwrap().clone())
        .unwrap_or_else(|| "off".into())
}

#[tauri::command]
fn workspace_status(state: tauri::State<'_, Arc<PublishState>>) -> String {
    let slot = state.session.lock().unwrap();
    slot.as_ref()
        .map(|s| s.workspace.lock().unwrap().clone())
        .unwrap_or_else(|| "off".into())
}

#[tauri::command]
fn room_suggestions(state: tauri::State<'_, Arc<PublishState>>) -> serde_json::Value {
    let slot = state.session.lock().unwrap();
    slot.as_ref()
        .map(|s| s.suggestions.lock().unwrap().clone())
        .unwrap_or_else(|| serde_json::json!([]))
}

#[tauri::command]
fn stop_publish(state: tauri::State<'_, Arc<PublishState>>) {
    stop_publish_inner(&state);
}

fn main() {
    let shield = Arc::new(ShieldState {
        frozen: AtomicBool::new(false),
        global_panic_ready: AtomicBool::new(false),
        focus_guard: std::sync::Mutex::new(None),
        allowlist: std::sync::Mutex::new(Vec::new()),
    });

    let publish = Arc::new(PublishState {
        session: std::sync::Mutex::new(None),
    });

    tauri::Builder::default()
        .manage(shield)
        .manage(publish)
        .invoke_handler(tauri::generate_handler![
            list_windows,
            capture_frame,
            start_publish,
            stop_publish,
            publish_status,
            send_telemetry,
            room_suggestions,
            workspace_status,
            recording_status,
            microphone_active,
            experimental_microphone_enabled,
            show_privacy_fixture,
            shield_status,
            set_allowlist,
            set_panic,
            set_focus_guard,
            scan_text,
            check_path,
        ])
        .setup(|app| {
            #[cfg(any(target_os = "macos", target_os = "windows", target_os = "linux"))]
            {
                #[cfg(target_os = "macos")]
                let hotkey = "super+shift+x";
                #[cfg(not(target_os = "macos"))]
                let hotkey = "ctrl+shift+x";
                // Register exactly one key combination. No global keystroke log or clipboard access.
                let plugin = tauri_plugin_global_shortcut::Builder::new()
                    .with_handler(|app, _, event| {
                        if event.state == ShortcutState::Pressed {
                            let shield = app.state::<Arc<ShieldState>>();
                            shield.frozen.store(true, Ordering::SeqCst);
                            let publish = app.state::<Arc<PublishState>>();
                            stop_publish_inner(&publish);
                        }
                    })
                    .build();
                if app.handle().plugin(plugin).is_ok()
                    && app.global_shortcut().register(hotkey).is_ok()
                {
                    app.state::<Arc<ShieldState>>()
                        .global_panic_ready
                        .store(true, Ordering::SeqCst);
                }
            }

            #[cfg(target_os = "macos")]
            if let Ok(dir) = app.path().resource_dir() {
                let helper = dir.join("runtime/vision-ocr");
                if helper.is_file() {
                    ocr::set_bundled_ocr(helper);
                }
            }
            #[cfg(not(target_os = "macos"))]
            let _ = app;
            Ok(())
        })
        .on_window_event(|window, event| {
            if window.label() == "main" && matches!(event, tauri::WindowEvent::Destroyed) {
                stop_publish_inner(&window.state::<Arc<PublishState>>());
            }
        })
        .run(tauri::generate_context!())
        .expect("error while running VibeStream Broadcaster");
}
