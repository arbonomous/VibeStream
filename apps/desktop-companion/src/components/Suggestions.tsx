import { useEffect, useState } from "react";
import { roomSuggestions, sendTelemetry, type Suggestion } from "../lib/tauri";

export function Suggestions({ live }: { live: boolean }) {
  const [entries, setEntries] = useState<Suggestion[]>([]);
  const [notice, setNotice] = useState("");
  useEffect(() => {
    if (!live) {
      setEntries([]);
      setNotice("");
      return;
    }
    let closed = false;
    let timer: ReturnType<typeof setTimeout>;
    async function update() {
      try {
        const latest = await roomSuggestions();
        if (!closed) setEntries(latest);
      } catch {
        if (!closed) setEntries([]);
      } finally {
        if (!closed) timer = setTimeout(update, 1000);
      }
    }
    update();
    return () => {
      closed = true;
      clearTimeout(timer);
    };
  }, [live]);
  if (!live) return null;
  const winner = entries
    .filter((item) => !item.accepted)
    .sort((a, b) => b.votes - a.votes)[0];
  return (
    <section
      style={{
        border: "1px solid #3f3f46",
        background: "#18181b",
        borderRadius: 10,
        padding: 14,
      }}
    >
      <h2 style={{ fontSize: 15, margin: 0 }}>Top viewer suggestion</h2>
      {winner ? (
        <>
          <p style={{ overflowWrap: "anywhere", fontSize: 13 }}>
            {winner.text}
          </p>
          <button
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(winner.text);
                await sendTelemetry("accept_coprompt", { id: winner.id });
                setNotice(
                  "Copied. The prompt won't be sent to your editor automatically.",
                );
              } catch {
                setNotice(
                  "Couldn't finish accepting the suggestion. You can copy the text manually.",
                );
              }
            }}
          >
            Accept and copy ({winner.votes})
          </button>
        </>
      ) : (
        <p style={{ fontSize: 13, color: "#a1a1aa" }}>No open suggestions.</p>
      )}
      {notice && (
        <p role="status" style={{ fontSize: 12, color: "#a1a1aa" }}>
          {notice}
        </p>
      )}
    </section>
  );
}
