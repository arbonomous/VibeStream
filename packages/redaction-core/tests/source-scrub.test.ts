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
    expect(scrubSource("broken.json", '{"password": "unfinished')).toBeNull();
    expect(
      scrubSource("status.txt", "email fixture@example.invalid")?.text,
    ).toBe("email [REDACTED]");
  });
  it("masks nested sensitive values in JSON while preserving null, valid JSON, and benign fields", () => {
    const raw = `{
  "port": 8080,
  "optionalToken": null,
  "password": "hi there",
  "pinToken": 123456,
  "refreshToken": ["a", "b"],
  "credentials": { "user": "dev", "secret": "low entropy" },
  "nested": { "\\u0070assword": "unicode key", "apiKey": "short key" }
}`;
    const result = scrubSource("config.json", raw);
    expect(result).not.toBeNull();
    expect(result?.structuredRedactions).toBe(6);
    const parsed = JSON.parse(result!.text);
    expect(parsed).toEqual({
      port: 8080,
      optionalToken: null,
      password: "[REDACTED]",
      pinToken: "[REDACTED]",
      refreshToken: "[REDACTED]",
      credentials: "[REDACTED]",
      nested: { password: "[REDACTED]", apiKey: "[REDACTED]" },
    });
  });
  it("preserves package.json dependency entries while redacting other sensitive fields", () => {
    const raw = JSON.stringify({
      name: "fixture-app",
      dependencies: { jsonwebtoken: "^9.0.0", express: "^4.18.0" },
      devDependencies: { "oidc-token": "^1.0.0" },
      config: { apiKey: "plain text secret" },
    });
    const result = scrubSource("apps/web/package.json", raw);
    expect(result).not.toBeNull();
    const parsed = JSON.parse(result!.text);
    expect(parsed.dependencies.jsonwebtoken).toBe("^9.0.0");
    expect(parsed.devDependencies["oidc-token"]).toBe("^1.0.0");
    expect(parsed.config.apiKey).toBe("[REDACTED]");
    expect(result?.structuredRedactions).toBe(1);
  });
});
