import { describe, expect, it } from "vitest";
import { scrubSource } from "../src/source-scrub.js";

describe("structured source scrubbing", () => {
  it("masks low-entropy nested expressions in TypeScript without modifying safe values", () => {
    const text =
      'const config = { password: ("hi there" as const), nested: { apiKey: `some ${suffix}` }, port: 8080 };';
    const result = scrubSource("config.ts", text);
    expect(result?.text).toBe(
      'const config = { password: ("[REDACTED]" as const), nested: { apiKey: "[REDACTED]" }, port: 8080 };',
    );
    expect(result?.structuredRedactions).toBe(2);
  });
  it("masks assignments and preserves ordinary variable values", () => {
    expect(
      scrubSource(
        "config.js",
        'settings["password"] = "fixture expression"; const token = ["sample pieces"]; const msg = "ordinary text";',
      )?.text,
    ).toBe(
      'settings["password"] = "[REDACTED]"; const token = "[REDACTED]"; const msg = "ordinary text";',
    );
  });
  it("returns no text when supported source is incomplete and keeps text rules for other files", () => {
    expect(scrubSource("draft.ts", 'const password = "unfinished')).toBeNull();
    expect(
      scrubSource("status.txt", "email fixture@example.invalid")?.text,
    ).toBe("email [REDACTED]");
  });
});
