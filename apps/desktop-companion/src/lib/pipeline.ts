import { scrubText, isRestrictedPath } from "@vibestream/redaction-core";

/**
 * Simulated frame pipeline for the control UI / Redaction Preview Monitor.
 * In the Tauri build, frames come from ScreenCaptureKit / Graphics.Capture
 * and OCR word boxes come from the Rust side; the SAME redaction rules
 * (mirrored from redaction-core) decide what gets masked. Here, "frames" are
 * text lines from a mock IDE screen so the preview monitor demonstrates real
 * detection with the real shared library.
 */
export interface ScreenLine {
  id: number;
  windowId: string;
  text: string;
}

export interface MaskedLine extends ScreenLine {
  masked: boolean;
  rules: string[];
  safeText: string;
}

export function processLines(lines: ScreenLine[], allowlist: string[], focusedWindow: string): MaskedLine[] {
  return lines.map((line) => {
    // OS-level occlusion: non-allowlisted windows never reach the scanner;
    // viewers get the "Private Window / Streamer Away" card instead.
    if (!allowlist.includes(line.windowId)) {
      return { ...line, masked: true, rules: ["window-not-allowlisted"], safeText: "Private Window / Streamer Away" };
    }
    const { redactions } = scrubText(line.text);
    return {
      ...line,
      masked: redactions.length > 0,
      rules: redactions.map((r) => r.rule),
      safeText: redactions.length > 0 ? "█".repeat(Math.min(line.text.length, 60)) : line.text,
    };
  });
}

export function guardFileOpen(path: string): { allowed: boolean; reason?: string } {
  return isRestrictedPath(path)
    ? { allowed: false, reason: "restricted path - full-frame privacy blur until focus leaves" }
    : { allowed: true };
}

/** True when clipboard text matches a secret pattern (Cmd+V protection). */
export function clipboardLooksSecret(text: string): boolean {
  return scrubText(text).redactions.length > 0;
}

export const DEMO_WINDOWS = [
  { id: "ide", label: "VS Code - vibestream", allowlisted: true },
  { id: "terminal", label: "Terminal - pnpm dev", allowlisted: true },
  { id: "localhost", label: "Chrome - localhost:3000", allowlisted: true },
  { id: "passwords", label: "1Password", allowlisted: false },
  { id: "messages", label: "Messages", allowlisted: false },
] as const;

export function mockScreen(focusedWindow: string, injectKeys: boolean): ScreenLine[] {
  const ide: ScreenLine[] = [
    { id: 1, windowId: "ide", text: "import { createClient } from '@vibestream/sdk'" },
    { id: 2, windowId: "ide", text: "const client = createClient({ room: 'frostridge-live' })" },
  ];
  if (injectKeys) {
    // Assembled so no real-shaped secret sits in source.
    ide.push(
      { id: 3, windowId: "ide", text: `const key = "${"sk-" + "TestFAKE" + "9xQ2wL8pR4tN6vB1yD5uH3jK"}" // TODO remove` },
      { id: 4, windowId: "ide", text: `AWS_ACCESS_KEY_ID=${"AKIA" + "TESTFAKE7EXAMPLE"}` },
      { id: 5, windowId: "ide", text: "email me at streamer@example.com" },
    );
  }
  ide.push({ id: 6, windowId: "ide", text: "await client.publish(videoTrack)" });
  return [
    ...ide,
    { id: 7, windowId: "terminal", text: "$ pnpm dev --port 3000" },
    { id: 8, windowId: "passwords", text: "1Password - unlocked vault contents" },
    { id: 9, windowId: "messages", text: "iMessage conversation with Alex" },
  ];
}
