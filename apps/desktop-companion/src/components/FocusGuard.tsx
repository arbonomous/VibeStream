import { useState } from "react";
import { applyFocusGuard, isTauri } from "../lib/tauri";
export function FocusGuard({
  locked,
  enabled,
  onChange,
}: {
  locked: boolean;
  enabled: boolean;
  onChange: () => void;
}) {
  const [path, setPath] = useState("");
  const [notice, setNotice] = useState("");
  const [pending, setPending] = useState(false);
  if (!isTauri) return null;
  return (
    <form
      style={{
        padding: 14,
        display: "grid",
        gap: 8,
        border: "1px solid #3f3f46",
        borderRadius: 10,
      }}
      onSubmit={async (event) => {
        event.preventDefault();
        setPending(true);
        setNotice("");
        try {
          await applyFocusGuard(enabled ? "" : path.trim());
          onChange();
        } catch (error) {
          setNotice(String(error));
        } finally {
          setPending(false);
        }
      }}
    >
      <strong>Editor Focus Guard</strong>
      <p style={{ color: "#a1a1aa", fontSize: 12, margin: 0 }}>
        Optional. Use the local editor extension and allow only its editor
        window. Stale, restricted or unfocused signals show a private card.
        Other app content inside the editor still needs manual review.
      </p>
      <input
        aria-label="Editor focus guard file"
        value={path}
        onChange={(event) => setPath(event.target.value)}
        placeholder="Absolute path to focus.json"
        disabled={enabled || locked || pending}
      />
      <button disabled={locked || pending || (!enabled && !path.trim())}>
        {enabled ? "Turn off Focus Guard" : "Use Focus Guard"}
      </button>
      <p role="status" style={{ color: "#a1a1aa", fontSize: 12, margin: 0 }}>
        {notice ||
          (enabled
            ? "On. Keep the paired editor focused to share it."
            : "Off. The window still uses OCR scanning.")}
      </p>
    </form>
  );
}
