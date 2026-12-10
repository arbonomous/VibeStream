// Writes pre-scrubbed telemetry to one explicitly selected local Git workspace.
// Prompts come only from stdin, never CLI arguments or editor history.
import { open, realpath, lstat } from "node:fs/promises";
import { constants } from "node:fs";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { isAbsolute, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { randomUUID } from "node:crypto";
import { scrubText } from "@vibestream/redaction-core";
const use = `Usage: npm run telemetry:local -- /absolute/git-root init|prompt|status|build-succeeded [model-or-status]\nSupply prompt text through stdin. Nothing is transmitted by this command.`;
const STATUSES = [
  "Agent Thinking",
  "Applying Diff",
  "Running Build",
  "Manual Edit",
];
const run = promisify(execFile);
const [input, mode, arg, extra] = process.argv.slice(2);
function clean(value, max) {
  return scrubText(value).text.trim().slice(0, max);
}
async function main() {
  if (
    !input ||
    !isAbsolute(input) ||
    extra ||
    !["init", "prompt", "status", "build-succeeded"].includes(mode) ||
    (arg && mode !== "prompt" && mode !== "status")
  )
    throw new Error(use);
  const root = await exactGitRoot(input);
  const file = join(root, "vibestream-events.jsonl");
  if (mode === "init") {
    const newFile = await open(
      file,
      constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL,
      0o600,
    );
    await newFile.close();
    console.log(
      "Created an empty local feed. It is not shared until enabled in the Broadcaster.",
    );
    return;
  }
  let data;
  if (mode === "prompt") {
    if (process.stdin.isTTY)
      throw new Error("Pipe the prompt from the local command that owns it");
    const chunks = [];
    let len = 0;
    for await (const chunk of process.stdin) {
      len += chunk.length;
      if (len > 32 * 1024) throw new Error("Prompt exceeds input limit");
      chunks.push(chunk);
    }
    const text = clean(
      new TextDecoder("utf-8", { fatal: true }).decode(Buffer.concat(chunks)),
      1600,
    );
    if (!text) throw new Error("Prompt is empty");
    data = { type: "prompt", text, model: clean(arg || "Local CLI", 40) };
  } else if (mode === "status") {
    if (!STATUSES.includes(arg))
      throw new Error("Choose a recognized broadcast status");
    data = { type: "status", value: arg };
  } else data = { type: "build_succeeded", label: "Build passed" };
  await appendEvent(root, data);
  console.log("Appended one scrubbed local event.");
}
export async function exactGitRoot(input) {
  const root = await realpath(input);
  const { stdout } = await run(
    "git",
    ["-c", "core.fsmonitor=false", "rev-parse", "--show-toplevel"],
    {
      cwd: root,
      timeout: 2000,
      maxBuffer: 4096,
      env: {
        PATH: process.env.PATH,
        HOME: root,
        GIT_CONFIG_NOSYSTEM: "1",
        GIT_CONFIG_GLOBAL: "/dev/null",
        GIT_OPTIONAL_LOCKS: "0",
        GIT_TERMINAL_PROMPT: "0",
      },
    },
  );
  if (stdout.trim() !== root)
    throw new Error("Use the root of the selected Git repository");
  return root;
}
export async function appendEvent(root, data) {
  const file = join(root, "vibestream-events.jsonl");
  const line = JSON.stringify({ id: randomUUID(), ...data }) + "\n";
  if (line.length > 2200) throw new Error("Scrubbed event exceeds feed limit");
  const previous = await lstat(file);
  if (
    !previous.isFile() ||
    previous.nlink !== 1 ||
    (await realpath(file)) !== file
  )
    throw new Error("Feed must be a single local regular file");
  const f = await open(
    file,
    constants.O_WRONLY |
      constants.O_APPEND |
      constants.O_NOFOLLOW |
      constants.O_NONBLOCK,
  );
  try {
    const stat = await f.stat();
    if (
      !stat.isFile() ||
      stat.nlink !== 1 ||
      stat.ino !== previous.ino ||
      stat.dev !== previous.dev ||
      (process.platform !== "win32" && stat.mode & 0o077)
    )
      throw new Error(
        "Feed must be private and local (owner-only permissions)",
      );
    if (stat.size + Buffer.byteLength(line) > 64 * 1024)
      throw new Error(
        "Feed is full. Stop workspace sharing before rotating it, then re-enable the new feed.",
      );
    await f.appendFile(line, "utf8");
  } finally {
    await f.close();
  }
}
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(resolve(process.argv[1])).href
) {
  try {
    await main();
  } catch (error) {
    console.error(
      error?.code
        ? "Could not access the selected private feed."
        : error.message,
    );
    process.exitCode = 1;
  }
}
