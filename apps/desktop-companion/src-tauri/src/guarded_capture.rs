//! Shared capture gate used by the desktop publisher and isolated real-window tests.
use crate::{capture, focus_guard};

pub fn guarded_capture(
    id: &str,
    guard: Option<&focus_guard::FocusGuard>,
) -> Result<capture::FramePayload, String> {
    if let Some(guard) = guard {
        let Some(before) = guard.current() else {
            return capture::privacy_card(id);
        };
        if !capture::window_is_focused(id) {
            return capture::privacy_card(id);
        }
        let frame = capture::capture_window_png(id)?;
        if guard.current() != Some(before) || !capture::window_is_focused(id) {
            return capture::privacy_card(id);
        }
        return Ok(frame);
    }
    if !capture::window_is_focused(id) {
        return capture::privacy_card(id);
    }
    let frame = capture::capture_window_png(id)?;
    if !capture::window_is_focused(id) {
        return capture::privacy_card(id);
    }
    Ok(frame)
}
