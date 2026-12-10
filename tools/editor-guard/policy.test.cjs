const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const { execFileSync } = require("node:child_process");
const path = require("node:path");
const { tmpdir } = require("node:os");
const { allows } = require("./policy.cjs");
test("only ordinary files in the selected Git root may report safe", async () => {
  const dir = await fs.mkdtemp(path.join(tmpdir(), "vs-focus-policy-"));
  const root = await fs.realpath(dir);
  try {
    execFileSync("git", ["init", "-q", root]);
    const p = (name) => path.join(root, name);
    for (const f of [
      "normal.txt",
      ".env.production",
      "credentials_backup",
      "key.pem",
      "ignored.txt",
    ])
      await fs.writeFile(p(f), "synthetic");
    await fs.writeFile(p(".gitignore"), "ignored*\n");
    await fs.symlink(p("normal.txt"), p("linked.txt"));
    assert.equal(await allows(root, p("normal.txt")), true);
    for (const f of [
      ".env.production",
      "credentials_backup",
      "key.pem",
      "ignored.txt",
      "linked.txt",
      "missing.txt",
    ])
      assert.equal(await allows(root, p(f)), false, f);
    assert.equal(await allows(root, p("../outside.txt")), false);
    assert.equal(await allows(root, ""), false);
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
});
