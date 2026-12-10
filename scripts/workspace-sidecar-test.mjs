import assert from "node:assert/strict";
import {
  mkdtemp,
  writeFile,
  readFile,
  appendFile,
  rm,
  symlink,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execFileSync } from "node:child_process";
import { setTimeout as delay } from "node:timers/promises";
import { makeWorkspaceSidecar } from "../apps/desktop-companion/src-tauri/workspace-sidecar.mjs";
const root = await mkdtemp(join(tmpdir(), "vibestream-synthetic-"));
const file = (name) => join(root, name);
const git = (...args) =>
  execFileSync("git", args, { cwd: root, stdio: "pipe" });
const credential = "sk-" + "SyntheticOnly".repeat(3);
const event = (value) => JSON.stringify(value) + "\n";
let stop;
try {
  git("init", "-q");
  git("config", "user.name", "Fixture");
  git("config", "user.email", "fixture@example.invalid");
  await writeFile(file("shared.txt"), "initial shared line\n");
  await writeFile(
    file("public-config.ts"),
    'export const cfg={ token: "previous two words", kind: "before" };\n',
  );
  await writeFile(file("private.txt"), "no private content\n");
  await writeFile(file(".gitignore"), "ignored.txt\n");
  await writeFile(file("ignored.txt"), "not visible\n");
  await writeFile(file(".gitattributes"), "shared.txt filter=noexec\n");
  await writeFile(
    file("vibestream-events.jsonl"),
    event({ type: "prompt", text: "Never replay OLD FIXTURE" }),
  );
  git(
    "add",
    ".gitignore",
    ".gitattributes",
    "shared.txt",
    "private.txt",
    "public-config.ts",
  );
  git("add", "-f", "ignored.txt");
  git("commit", "-qm", "synthetic files");
  git("config", "filter.noexec.clean", `touch ${file("filter-ran")}; cat`);
  const seen = [];
  await assert.rejects(
    makeWorkspaceSidecar(root, ["../outside"], null, () => {}),
  );
  await assert.rejects(
    makeWorkspaceSidecar(root, [".env.local"], null, () => {}),
  );
  await symlink(file("private.txt"), file("link.txt"));
  await assert.rejects(
    makeWorkspaceSidecar(root, ["link.txt"], null, () => {}),
  );
  stop = await makeWorkspaceSidecar(
    root,
    ["shared.txt", "ignored.txt", "public-config.ts"],
    "vibestream-events.jsonl",
    (channel, payload) => seen.push({ channel, payload }),
  );
  assert.deepEqual(seen, []);
  await writeFile(file("shared.txt"), `public marker ${credential}\n`);
  await writeFile(
    file("public-config.ts"),
    'export const cfg={ token: "replacement two words", kind: "after" };\n',
  );
  await writeFile(file("private.txt"), "PRIVATE FILE MARKER\n");
  await writeFile(file("ignored.txt"), "IGNORED FILE MARKER\n");
  await appendFile(
    file("vibestream-events.jsonl"),
    event({
      type: "prompt",
      model: "Fixture",
      text: `prompt marker ${credential}`,
    }) + event({ type: "build_succeeded", label: "Build fixture" }),
  );
  for (let i = 0; i < 70 && seen.length < 4; i++) await delay(100);
  assert.deepEqual(
    seen.map((x) => x.channel),
    ["diff", "diff", "prompt", "build_succeeded"],
  );
  const wire = JSON.stringify(seen);
  assert.ok(wire.includes("public marker [REDACTED]"));
  assert.ok(wire.includes("prompt marker [REDACTED]"));
  assert.ok(wire.includes("public-config.ts"));
  for (const forbidden of [
    credential,
    "OLD FIXTURE",
    "replacement two words",
    "previous two words",
    "PRIVATE FILE MARKER",
    "IGNORED FILE MARKER",
    root,
  ])
    assert.ok(!wire.includes(forbidden));
  await assert.rejects(readFile(file("filter-ran")));
  stop();
  await writeFile(file("shared.txt"), "after stop\n");
  await delay(2700);
  assert.equal(seen.length, 4);
  console.log(
    "PASS: opt-in workspace telemetry masks text before transport; skips old, ignored, restricted, symlink and unselected files; Git filters never run; stop is final",
  );
} finally {
  stop?.();
  await rm(root, { recursive: true, force: true });
}
