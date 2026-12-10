const { test } = require("node:test");
const assert = require("node:assert/strict");
const { unsafePaste } = require("./clipboard-policy.cjs");
test("known synthetic tokens are blocked without exposing the clipboard", () => {
  for (const fixture of [
    "AKIAIOSFODNN7EXAMPLE",
    "sk-" + "MockSynthetic42".repeat(3),
    "-----BEGIN PRIVATE KEY-----",
    "example@test.invalid",
    "127.0.0.1",
    null,
    "a".repeat(65537),
  ])
    assert.equal(unsafePaste(fixture), true);
  assert.equal(unsafePaste('const title = "example";'), false);
});
