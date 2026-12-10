import { scrubSource } from "@vibestream/redaction-core/source";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { lstat, realpath, open } from "node:fs/promises";
import { constants } from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";
import { createTwoFilesPatch } from "diff";
import { isRestrictedPath, scrubText } from "@vibestream/redaction-core";

const run = promisify(execFile);
const clean = (value, max) =>
  typeof value === "string" ? scrubText(value).text.trim().slice(0, max) : "";
const containsPath = (value) =>
  typeof value === "string" &&
  /^[A-Za-z0-9][A-Za-z0-9._/-]{0,159}$/.test(value) &&
  !value.split("/").some((part) => ["", ".", "..", ".git"].includes(part)) &&
  !isRestrictedPath(value);

export async function makeWorkspaceSidecar(rootInput, paths, promptFile, send) {
  if (typeof rootInput !== "string" || !path.isAbsolute(rootInput))
    throw new Error("Choose an absolute workspace path");
  if (
    !Array.isArray(paths) ||
    paths.length > 20 ||
    paths.some((value) => !containsPath(value))
  )
    throw new Error("Use up to 20 explicitly allowed, nonrestricted paths");
  if (
    promptFile &&
    (promptFile !== "vibestream-events.jsonl" || paths.includes(promptFile))
  )
    throw new Error("Only the dedicated event file is supported");
  if (!paths.length && !promptFile) throw new Error("Choose what to share");
  const root = await realpath(rootInput);
  let closed = false;
  let timer;
  const hashes = new Map();
  let promptHashes = new Set();
  const env = {
    PATH: process.env.PATH,
    HOME: root,
    GIT_CONFIG_NOSYSTEM: "1",
    GIT_CONFIG_GLOBAL: "/dev/null",
    GIT_TERMINAL_PROMPT: "0",
    GIT_OPTIONAL_LOCKS: "0",
  };
  const git = async (args) =>
    (
      await run("git", ["-c", "core.fsmonitor=false", ...args], {
        cwd: root,
        env,
        timeout: 3500,
        maxBuffer: 128 * 1024,
        encoding: "buffer",
      })
    ).stdout;
  const decode = (data) =>
    new TextDecoder("utf-8", { fatal: true }).decode(data);
  if (decode(await git(["rev-parse", "--show-toplevel"])).trim() !== root)
    throw new Error("Workspace must be the selected Git repository root");
  async function checked(relative, max) {
    const full = path.join(root, relative);
    const stat = await lstat(full);
    if (
      !stat.isFile() ||
      stat.isSymbolicLink() ||
      stat.nlink !== 1 ||
      stat.size > max ||
      (await realpath(full)) !== full
    )
      throw new Error(
        "File must be small, local, regular and contained in the workspace",
      );
    return full;
  }
  for (const selected of paths) await checked(selected, 128 * 1024);
  if (promptFile) await checked(promptFile, 64 * 1024);
  async function read(relative, max) {
    const full = await checked(relative, max);
    const file = await open(
      full,
      constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK,
    );
    try {
      const stat = await file.stat();
      if (!stat.isFile() || stat.nlink !== 1 || stat.size > max)
        throw new Error("Invalid source file");
      const data = Buffer.alloc(max + 1);
      const { bytesRead } = await file.read(data, 0, data.length, 0);
      if (bytesRead > max || data.subarray(0, bytesRead).includes(0))
        throw new Error("Not a small text source");
      return decode(data.subarray(0, bytesRead));
    } finally {
      await file.close();
    }
  }
  async function events(emit) {
    if (!promptFile) return;
    const data = await read(promptFile, 64 * 1024);
    const now = new Set();
    for (const line of data.split("\n").slice(0, -1).slice(-100)) {
      const hash = createHash("sha256").update(line).digest("hex");
      if (now.has(hash)) continue;
      now.add(hash);
      if (!emit || closed || promptHashes.has(hash) || line.length > 2200)
        continue;
      let message;
      try {
        message = JSON.parse(line);
      } catch {
        continue;
      }
      if (message?.type === "prompt" && clean(message.text, 1600))
        send("prompt", {
          text: clean(message.text, 1600),
          model: clean(message.model, 40),
        });
      if (message?.type === "build_succeeded")
        send("build_succeeded", {
          label: clean(message.label, 90) || "Build passed",
        });
      if (
        message?.type === "status" &&
        [
          "Agent Thinking",
          "Applying Diff",
          "Running Build",
          "Manual Edit",
        ].includes(message.value)
      )
        send("status", message.value);
    }
    promptHashes = now;
  }
  async function scan(emit) {
    for (const relative of paths) {
      if (closed) return;
      try {
        await checked(relative, 128 * 1024);
        if (!decode(await git(["ls-files", "--", relative])).trim()) continue;
        // An ignored path stays excluded even if it was tracked by mistake.
        const ignores = await git([
          "check-ignore",
          "--no-index",
          "--",
          relative,
        ]).then(
          () => true,
          (error) => {
            if (error.code === 1) return false;
            throw error;
          },
        );
        if (ignores) continue;
        // Ask Git only for the committed blob. Read the working file ourselves
        // so repository-configured external diff and clean filters never run.
        const previous = await git(["cat-file", "blob", `HEAD:${relative}`]);
        if (previous.includes(0)) continue;
        const current = await read(relative, 128 * 1024);
        // Scrub both sides as complete text before diffing, including multiline
        // PEM blocks. Do not send filenames in headers or unchanged context.
        const before = scrubSource(relative, decode(previous));
        const after = scrubSource(relative, current);
        if (!before || !after) continue;
        const patch = createTwoFilesPatch(
          "before",
          "after",
          before.text,
          after.text,
          "",
          "",
          { context: 0 },
        );
        const hunks = patch
          .split("\n")
          .filter((line) => /^[+-]/.test(line) && !/^(\+\+\+|---) /.test(line))
          .join("\n");
        const hash = createHash("sha256").update(hunks).digest("hex");
        const changed = hashes.get(relative) !== hash;
        hashes.set(relative, hash);
        if (!closed && emit && changed && clean(hunks, 2500))
          send("diff", {
            file: clean(relative, 120),
            patch: clean(hunks, 2500),
          });
      } catch {
        /* If a path stops meeting policy, send nothing about it. */
      }
    }
    if (!closed) await events(emit).catch(() => {});
  }
  // Baseline is never emitted, even when it contains old recorded events.
  await scan(false);
  const tick = async () => {
    await scan(true).catch(() => {});
    if (!closed) timer = setTimeout(tick, 2500);
  };
  timer = setTimeout(tick, 2500);
  return () => {
    closed = true;
    clearTimeout(timer);
  };
}
