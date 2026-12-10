"use client";

import { useEffect, useRef, useState } from "react";
import type {
  ChatMessage,
  CoPrompt,
  DiffHunk,
  PromptFeedItem,
  AgentStatus,
  Chapter,
} from "./types";

type RoomState = {
  chat: ChatMessage[];
  coPrompts: CoPrompt[];
  diffs: DiffHunk[];
  prompts: PromptFeedItem[];
  chapters: Chapter[];
  status: AgentStatus | null;
  startedAt: number | null;
  capture: { mode: "scanning" | "private"; observedAt: number } | null;
};
const empty: RoomState = {
  chat: [],
  coPrompts: [],
  diffs: [],
  prompts: [],
  chapters: [],
  status: null,
  startedAt: null,
  capture: null,
};

export function useRealtime(
  slug: string,
  paused: boolean,
  code: string | undefined,
) {
  const [view, setView] = useState<{
    slug: string;
    connected: boolean;
    room: RoomState;
  }>({ slug, connected: false, room: empty });
  const socket = useRef<WebSocket | null>(null);
  const [notice, setNotice] = useState("");
  useEffect(() => {
    if (paused) return;
    let disposed = false;
    let timer: ReturnType<typeof setTimeout>;
    let delay = 500;
    const base = (
      process.env.NEXT_PUBLIC_REALTIME_URL ?? "ws://localhost:8787"
    ).replace(/\/$/, "");
    function connect() {
      let ws: WebSocket;
      try {
        ws = new WebSocket(`${base}/stream/${slug}`);
      } catch {
        return;
      }
      socket.current = ws;
      ws.onopen = () => {
        if (code !== undefined)
          ws.send(JSON.stringify({ channel: "authorize", code }));
      };
      ws.onmessage = (event) => {
        if (disposed) return;
        try {
          const message = JSON.parse(event.data);
          if (message.channel === "error") {
            setNotice("Your message could not be saved. Try sending it again.");
            return;
          }
          if (
            message.channel !== "snapshot" ||
            !Array.isArray(message.chat) ||
            !Array.isArray(message.chapters)
          )
            return;
          delay = 500;
          setView({ slug, connected: true, room: message });
        } catch {
          /* A malformed message does not replace the last snapshot. */
        }
      };
      ws.onclose = (event) => {
        if (disposed) return;
        setView((v) =>
          v.slug === slug
            ? { ...v, connected: false }
            : { slug, connected: false, room: empty },
        );
        if (event.code === 4401) return;
        timer = setTimeout(connect, delay);
        delay = Math.min(15_000, delay * 2);
      };
    }
    connect();
    return () => {
      disposed = true;
      clearTimeout(timer);
      socket.current?.close();
      socket.current = null;
    };
  }, [slug, paused, code]);
  function send(payload: unknown) {
    if (
      view.slug !== slug ||
      !view.connected ||
      socket.current?.readyState !== WebSocket.OPEN
    )
      return false;
    socket.current.send(JSON.stringify(payload));
    return true;
  }
  return {
    room: !paused && view.slug === slug ? view.room : empty,
    connected: !paused && view.slug === slug && view.connected,
    notice,
    send,
  };
}
