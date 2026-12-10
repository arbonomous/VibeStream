import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { setTimeout as delay } from "node:timers/promises";
import { makeWorkspaceSidecar } from "../apps/desktop-companion/src-tauri/workspace-sidecar.mjs";
const root = await mkdtemp(join(tmpdir(), "vs-cursor-fixture-"));
const other = await mkdtemp(join(tmpdir(), "vs-cursor-other-"));
let stop;
try {
  for (const dir of [root, other]) {
    assert.equal(spawnSync("git", ["init", "-q", dir]).status, 0);
    assert.equal(
      spawnSync(process.execPath, ["scripts/workspace-event.mjs", dir, "init"])
        .status,
      0,
    );
  }
  const base = {
    hook_event_name: "beforeSubmitPrompt",
    workspace_roots: [root],
    prompt: "[vibestream-share]\nUse a fixture",
    model: "Cursor synthetic model",
    attachments: [],
  };
  const pipe = (json) => {
    const result = spawnSync(
      process.execPath,
      ["scripts/cursor-prompt-hook.mjs", "--workspace", root],
      {
        input: typeof json === "string" ? json : JSON.stringify(json),
        encoding: "utf8",
      },
    );
    assert.equal(result.status, 0);
    assert.equal(result.stderr, "");
    assert.deepEqual(JSON.parse(result.stdout), { continue: true });
  };
  const feed = join(root, "vibestream-events.jsonl");
  const delivered = [];
  stop = await makeWorkspaceSidecar(
    root,
    [],
    "vibestream-events.jsonl",
    (channel, payload) => delivered.push({ channel, payload }),
  );
  for (const event of [
    "{bad",
    { ...base, prompt: "An unmarked private message" },
    { ...base, workspace_roots: [other] },
    { ...base, workspace_roots: [root, other] },
    { ...base, attachments: [{ type: "file", file_path: "fake-only" }] },
    { ...base, hook_event_name: "afterAgentResponse" },
  ])
    pipe(event);
  assert.equal(await readFile(feed, "utf8"), "");
  const fake = "sk-" + "FixtureData13".repeat(3);
  pipe({
    ...base,
    prompt: `[vibestream-share]\nUse a fixture with ${fake}`,
    transcript_path: join(root, "never-read.json"),
    user_email: "synthetic@example.invalid",
  });
  for (let i = 0; i < 30 && !delivered.length; i++) await delay(100);
  assert.deepEqual(delivered, [
    {
      channel: "prompt",
      payload: {
        text: "Use a fixture with [REDACTED]",
        model: "Cursor synthetic model",
      },
    },
  ]);
  const saved = await readFile(feed, "utf8");
  for (const forbidden of [
    fake,
    root,
    "transcript_path",
    "user_email",
    "unmarked",
    "attachments",
  ])
    assert.ok(!saved.includes(forbidden));
  assert.equal(
    await readFile(join(other, "vibestream-events.jsonl"), "utf8"),
    "",
  );
  console.log(
    "PASS: only explicit Cursor prompt from the selected Git root enters the existing sidecar; ignored all other envelope content and continued Cursor normally",
  );
} finally {
  stop?.();
  await Promise.all(
    [root, other].map((dir) => rm(dir, { recursive: true, force: true })),
  );
}
