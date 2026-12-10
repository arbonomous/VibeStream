import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  mkdtemp,
  readFile,
  rm,
  symlink,
  unlink,
  writeFile,
} from "node:fs/promises";
import { setTimeout as delay } from "node:timers/promises";
import { makeWorkspaceSidecar } from "../apps/desktop-companion/src-tauri/workspace-sidecar.mjs";
const root = await mkdtemp(join(tmpdir(), "vs-cli-fixture-"));
const feed = join(root, "vibestream-events.jsonl");
let stop;
const send = (...args) =>
  spawnSync(process.execPath, ["scripts/workspace-event.mjs", root, ...args]);
try {
  assert.equal(spawnSync("git", ["init", "-q", root]).status, 0);
  assert.equal(send("init").status, 0);
  assert.notEqual(send("init").status, 0);
  assert.equal(send("status", "Manual Edit").status, 0);
  const emitted = [];
  stop = await makeWorkspaceSidecar(
    root,
    [],
    "vibestream-events.jsonl",
    (channel, payload) => emitted.push({ channel, payload }),
  );
  const fake = "sk-" + "syntheticOnly1".repeat(3);
  assert.equal(
    spawnSync(
      process.execPath,
      ["scripts/workspace-event.mjs", root, "prompt", "Synthetic model"],
      { input: `Use a fixture ${fake}` },
    ).status,
    0,
  );
  assert.equal(send("build-succeeded").status, 0);
  for (let i = 0; i < 30 && emitted.length < 2; i++) await delay(100);
  assert.deepEqual(emitted, [
    {
      channel: "prompt",
      payload: { text: "Use a fixture [REDACTED]", model: "Synthetic model" },
    },
    { channel: "build_succeeded", payload: { label: "Build passed" } },
  ]);
  assert.ok(!(await readFile(feed, "utf8")).includes(fake));
  const outside = join(root, "original.txt");
  await writeFile(outside, "untouched");
  await unlink(feed);
  await symlink(outside, feed);
  assert.notEqual(send("build-succeeded").status, 0);
  assert.equal(await readFile(outside, "utf8"), "untouched");
  console.log(
    "PASS: explicit workspace CLI writes scrubbed prompt/build metadata, ignores baseline and refuses a linked feed",
  );
} finally {
  stop?.();
  await rm(root, { recursive: true, force: true });
}
