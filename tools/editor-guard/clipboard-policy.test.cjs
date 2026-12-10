const { test } = require("node:test");
const assert = require("node:assert/strict");
const { unsafePaste } = require("./clipboard-policy.cjs");
test("known synthetic tokens and high-entropy secrets are blocked without exposing the clipboard", () => {
  const j = (...parts) => parts.join("");
  for (const fixture of [
    j("AKIA", "IOSFODNN7EXAMPLE"),
    j("sk-", "MockSynthetic42".repeat(3)),
    j("sk", "_live_", "4eC39HqLyjWDarjtT1zdp7dc"),
    j("rk", "_test_", "4eC39HqLyjWDarjtT1zdp7dc"),
    j("xoxb-", "123456789012-123456789012-AbCdEfGhIjKlMnOpQrStUvWx"),
    j("AIza", "SyD4iE2xVSpk7LOpoyqTG1k1Td3E2vJ8k1c"),
    "-----BEGIN PRIVATE KEY-----",
    "-----BEGIN ENCRYPTED PRIVATE KEY BLOCK-----",
    "postgres://u:p@db.internal:5432/app",
    "redis://:pass@host:6379",
    "Xq7Lm9V2sK4pR8tN5wZ1yB6uD3fH0jGa",
    "example@test.invalid",
    "127.0.0.1",
    null,
    "a".repeat(65537),
  ])
    assert.equal(unsafePaste(fixture), true, String(fixture));
  for (const safe of [
    'const title = "example";',
    "https://github.com/arbonomous/VibeStream",
    "internationalization",
    "AbstractComponentConfigurationFactory",
  ])
    assert.equal(unsafePaste(safe), false, safe);
});
