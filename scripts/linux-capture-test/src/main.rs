//! Isolated Linux window smoke test, not a macOS or Cursor test.
#[path = "../../../apps/desktop-companion/src-tauri/src/capture.rs"]
mod capture;
#[path = "../../../apps/desktop-companion/src-tauri/src/focus_guard.rs"]
mod focus_guard;
#[path = "../../../apps/desktop-companion/src-tauri/src/guarded_capture.rs"]
mod guarded_capture;
#[path = "../../../apps/desktop-companion/src-tauri/src/ocr.rs"]
mod ocr;
#[path = "../../../apps/desktop-companion/src-tauri/src/redact.rs"]
mod redact;

use base64::Engine;
use std::io::Write;
use std::process::Command;
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

fn main() {
    let args: Vec<String> = std::env::args().skip(1).collect();
    assert_eq!(
        args.len(),
        4,
        "pass selected title, nonselected title, output PNG path and synthetic signal folder"
    );
    let deadline = Instant::now() + Duration::from_secs(15);
    let selected = loop {
        let windows = capture::enumerate_native();
        if let Some(target) = windows.iter().find(|w| w.title.starts_with(&args[0])) {
            if windows.iter().any(|w| w.title.starts_with(&args[1])) {
                assert!(
                    !target.allowlisted,
                    "capture inventory must not mark a window allowed"
                );
                break target.id.clone();
            }
        }
        assert!(
            Instant::now() < deadline,
            "both synthetic windows must be present"
        );
        std::thread::sleep(Duration::from_millis(100));
    };
    assert!(
        capture::window_is_focused(&selected),
        "selected window should initially be focused"
    );
    let windows = capture::enumerate_native();
    let other = windows
        .iter()
        .find(|w| w.title.starts_with(&args[1]))
        .unwrap();
    assert!(
        !capture::window_is_focused(&other.id),
        "unselected window must not look focused"
    );
    let card = capture::privacy_card(&selected).unwrap();
    let card_pixels = base64::engine::general_purpose::STANDARD
        .decode(card.png_base64)
        .unwrap();
    assert_eq!(image::load_from_memory(&card_pixels).unwrap().width(), 640);
    let frame = guarded_capture::guarded_capture(&selected, None)
        .expect("only the selected fixture window should be scanned");
    assert!(frame.redacted && frame.boxes >= 1);
    assert_eq!(frame.window_id, selected);
    let png = base64::engine::general_purpose::STANDARD
        .decode(frame.png_base64)
        .unwrap();
    let img = image::load_from_memory(&png).unwrap();
    assert_eq!((img.width(), img.height()), (frame.width, frame.height));
    let png = img.into_rgb8();
    let foreign_pixels = png
        .pixels()
        .filter(|p| p[0] > 215 && p[1] < 50 && (55..120).contains(&p[2]))
        .count();
    assert!(
        foreign_pixels < 20,
        "the second window's marker background must not appear"
    );
    let focus = std::fs::canonicalize(&args[3]).unwrap().join("focus.json");
    let now_ms = || {
        SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap()
            .as_millis()
    };
    let write_signal = |counter: u64, safe: bool, age: u128| {
        use std::os::unix::fs::OpenOptionsExt;
        let temp = focus.with_extension("pending");
        let mut file = std::fs::OpenOptions::new()
            .create_new(true)
            .write(true)
            .mode(0o600)
            .open(&temp)
            .unwrap();
        write!(file,"{{\"session\":\"01234567-0123-0123-0123-012345678901\",\"generation\":{counter},\"safe\":{safe},\"at\":{}}}",now_ms()-age).unwrap();
        std::fs::rename(temp, &focus).unwrap();
    };
    write_signal(1, false, 0);
    let guard = focus_guard::FocusGuard::new(focus.to_str().unwrap()).unwrap();
    let private = guarded_capture::guarded_capture(&selected, Some(&guard)).unwrap();
    assert!(private.private_card && private.boxes == 0);
    write_signal(2, true, 10_000);
    let stale = guarded_capture::guarded_capture(&selected, Some(&guard)).unwrap();
    assert_eq!(stale.png_base64, private.png_base64);
    let switch = |id: &str| {
        assert!(Command::new("wmctrl")
            .args([
                "-ia",
                &format!(
                    "0x{:x}",
                    id.split(':').last().unwrap().parse::<u32>().unwrap()
                )
            ])
            .status()
            .unwrap()
            .success());
        let until = Instant::now() + Duration::from_secs(3);
        while !capture::window_is_focused(id) {
            assert!(Instant::now() < until, "window focus did not move");
            std::thread::sleep(Duration::from_millis(25));
        }
    };
    // Publish a fresh, stable generation while the real OCR subprocess scans.
    let clean_signal = {
        let running = std::sync::atomic::AtomicBool::new(true);
        let frame = std::thread::scope(|worker| {
            write_signal(3, true, 0);
            let refresh = worker.spawn(|| {
                while running.load(std::sync::atomic::Ordering::Acquire) {
                    std::thread::sleep(Duration::from_millis(80));
                    write_signal(3, true, 0);
                }
            });
            let frame = guarded_capture::guarded_capture(&selected, Some(&guard));
            running.store(false, std::sync::atomic::Ordering::Release);
            refresh.join().unwrap();
            frame
        });
        frame.unwrap()
    };
    assert!(!clean_signal.private_card && clean_signal.boxes > 0);
    switch(&other.id);
    let hidden = guarded_capture::guarded_capture(&selected, None).unwrap();
    let hidden_guarded = guarded_capture::guarded_capture(&selected, Some(&guard)).unwrap();
    assert_eq!(hidden_guarded.png_base64, private.png_base64);
    assert!(hidden.private_card);
    assert_eq!(hidden.png_base64, private.png_base64);
    switch(&selected);
    let restored = guarded_capture::guarded_capture(&selected, None).unwrap();
    assert!(!restored.private_card && restored.boxes > 0);
    println!("PASS: the actual shared capture gate replaced restricted, stale and unfocused states with stock pixels, then resumed masked output");
    assert!(
        capture::capture_window_png("0:0").is_err(),
        "a missing window must never produce a frame"
    );
    #[cfg(target_os = "linux")]
    {
        std::env::set_var("VS_OCR_BIN", "/nonexistent/vibestream-ocr-smoke-test");
        assert!(
            capture::capture_window_png(&selected).is_err(),
            "unavailable OCR must never return a frame"
        );
    }
    png.save(&args[2]).unwrap();
    std::fs::write(format!("{}.private.png", args[2]), card_pixels).unwrap();
    println!("PASS: production window inventory, per-window X11 capture and OCR masking on a real isolated window");
}
