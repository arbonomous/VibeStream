import type { StreamSummary, PromptFeedItem, DiffHunk, CoPrompt } from "./types";

/**
 * Demo data, clearly simulated. Served when DATABASE_URL / the realtime
 * socket are unavailable so the UI is explorable with zero infrastructure.
 * Anything from here is labeled "demo" in the UI.
 */
export const DEMO_STREAMS: StreamSummary[] = [
  {
    id: "st_demo_frostridge",
    slug: "frostridge-live",
    title: "Building a disc golf game with Claude - day 12",
    streamer: "arbonomous",
    live: true,
    viewers: 42,
    shieldActive: true,
    stack: ["Next.js", "Three.js", "Claude"],
    startedAt: new Date(Date.now() - 1000 * 60 * 47).toISOString(),
  },
  {
    id: "st_demo_rust",
    slug: "rust-rewrites",
    title: "Rewriting my API in Rust, live and unscripted",
    streamer: "ferris_fan",
    live: true,
    viewers: 18,
    shieldActive: true,
    stack: ["Rust", "Axum", "Cursor"],
    startedAt: new Date(Date.now() - 1000 * 60 * 12).toISOString(),
  },
  {
    id: "st_demo_offline",
    slug: "vibe-basics",
    title: "Vibe coding basics: prompts to product",
    streamer: "nocta",
    live: false,
    viewers: 0,
    shieldActive: false,
    stack: ["Vite", "React"],
    startedAt: null,
  },
];

export const DEMO_PROMPT_FEED: PromptFeedItem[] = [
  {
    id: "pf1",
    at: new Date(Date.now() - 1000 * 60 * 3).toISOString(),
    model: "claude-sonnet",
    text: "Add a wind slider that affects disc flight, keep it user friendly",
  },
  {
    id: "pf2",
    at: new Date(Date.now() - 1000 * 60 * 2).toISOString(),
    model: "claude-sonnet",
    text: "Use the weather API at [REDACTED] but never hardcode the key",
  },
];

export const DEMO_DIFFS: DiffHunk[] = [
  {
    id: "df1",
    at: new Date(Date.now() - 1000 * 90).toISOString(),
    file: "src/flight.ts",
    added: 24,
    removed: 3,
    patch: "+ const wind = useWind();\n+ velocity.x += wind.speed * dt;\n- velocity.x += 0;",
  },
];

export const DEMO_COPROMPTS: CoPrompt[] = [
  { id: "cp1", text: "Make the basket chains react when the disc hits", author: "viewer_jane", votes: 14 },
  { id: "cp2", text: "Add a replay of the best throw at the end", author: "putt_pirate", votes: 9 },
  { id: "cp3", text: "Show FPS in the corner for nerds", author: "gl_fps", votes: 3 },
];

export interface VodChapter {
  id: string;
  kind: "prompt_submitted" | "build_succeeded";
  label: string;
  offsetSeconds: number;
}

export const DEMO_CHAPTERS: VodChapter[] = [
  { id: "ch1", kind: "prompt_submitted", label: "Prompt: add wind slider", offsetSeconds: 184 },
  { id: "ch2", kind: "build_succeeded", label: "Build passed (physics update)", offsetSeconds: 411 },
  { id: "ch3", kind: "prompt_submitted", label: "Prompt: basket chain reaction", offsetSeconds: 960 },
];
