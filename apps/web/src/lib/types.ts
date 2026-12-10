export interface StreamSummary {
  id: string;
  slug: string;
  title: string;
  streamer: string;
  live: boolean;
  viewers: number;
  shieldActive: boolean;
  stack: string[];
  startedAt: string | null;
}

export interface PromptFeedItem {
  id: string;
  at: string;
  model: string;
  text: string; // already scrubbed by redaction-core before it left the broadcaster
}

export interface DiffHunk {
  id: string;
  at: string;
  file: string;
  added: number;
  removed: number;
  patch: string; // scrubbed
}

export interface ChatMessage {
  id: string;
  user: string;
  text: string;
  at: string;
}

export interface CoPrompt {
  id: string;
  text: string;
  author: string;
  votes: number;
  votedByMe?: boolean;
  accepted?: boolean;
}

export type AgentStatus =
  "Agent Thinking" | "Applying Diff" | "Running Build" | "Manual Edit";

export interface Chapter {
  id: string;
  kind: "prompt_submitted" | "build_succeeded";
  label: string;
  offsetSeconds: number;
}
