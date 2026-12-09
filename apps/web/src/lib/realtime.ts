"use client";

import { useEffect, useRef, useState } from "react";
import type { ChatMessage, CoPrompt, DiffHunk, PromptFeedItem, AgentStatus } from "./types";

/**
 * Client for apps/realtime (WebSocket). Message envelope:
 *   { channel: "chat" | "coprompt" | "diff" | "prompt" | "status", ...payload }
 * When the socket is unreachable the hook reports `connected: false` and the
 * UI keeps showing its demo data with a "simulated" label.
 */
export interface RealtimeState {
  connected: boolean;
  chat: ChatMessage[];
  coPrompts: CoPrompt[];
  diffs: DiffHunk[];
  prompts: PromptFeedItem[];
  status: AgentStatus;
}

export function useRealtime(streamSlug: string, fallback: Omit<RealtimeState, "connected">) {
  const [state, setState] = useState<RealtimeState>({ connected: false, ...fallback });
  const wsRef = useRef<WebSocket | null>(null);

  useEffect(() => {
    const base = process.env.NEXT_PUBLIC_REALTIME_URL ?? "ws://localhost:8787"; // dev default; env wins
    let ws: WebSocket;
    try {
      ws = new WebSocket(`${base}/stream/${streamSlug}`);
    } catch {
      return;
    }
    wsRef.current = ws;
    ws.onopen = () => setState((s) => ({ ...s, connected: true }));
    ws.onclose = () => setState((s) => ({ ...s, connected: false }));
    ws.onerror = () => ws.close();
    ws.onmessage = (ev) => {
      try {
        const msg = JSON.parse(ev.data as string);
        setState((s) => {
          switch (msg.channel) {
            case "chat":
              return { ...s, chat: [...s.chat.slice(-99), msg.message as ChatMessage] };
            case "coprompts":
              return { ...s, coPrompts: msg.coPrompts as CoPrompt[] };
            case "diff":
              return { ...s, diffs: [...s.diffs.slice(-49), msg.diff as DiffHunk] };
            case "prompt":
              return { ...s, prompts: [...s.prompts.slice(-49), msg.prompt as PromptFeedItem] };
            case "status":
              return { ...s, status: msg.status as AgentStatus };
            default:
              return s;
          }
        });
      } catch {
        /* ignore malformed frames */
      }
    };
    return () => ws.close();
  }, [streamSlug]);

  function send(payload: unknown) {
    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(payload));
  }

  return { state, send };
}
