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
};
const empty: RoomState = {
  chat: [],
  coPrompts: [],
  diffs: [],
  prompts: [],
  chapters: [],
  status: null,
  startedAt: null,
};

export function useRealtime(slug: string, demo: boolean) {
  const [view, setView] = useState<{
    slug: string;
    connected: boolean;
    room: RoomState;
  }>({ slug, connected: false, room: empty });
  const socket = useRef<WebSocket | null>(null);
  useEffect(() => {
    if (demo) return;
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
      ws.onmessage = (event) => {
        if (disposed) return;
        try {
          const message = JSON.parse(event.data);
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
      ws.onclose = () => {
        if (disposed) return;
        setView((v) =>
          v.slug === slug
            ? { ...v, connected: false }
            : { slug, connected: false, room: empty },
        );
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
  }, [slug, demo]);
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
    room: view.slug === slug ? view.room : empty,
    connected: view.slug === slug && view.connected,
    send,
  };
}
