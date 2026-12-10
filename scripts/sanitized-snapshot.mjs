import { scrubSource } from "@vibestream/redaction-core/source";
// Deliberate local export. Nothing is uploaded or attached to a room.
import { execFileSync } from "node:child_process";
import { constants } from "node:fs";
import { open, realpath, lstat, writeFile } from "node:fs/promises";
import { isAbsolute, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { isRestrictedPath, scrubText } from "@vibestream/redaction-core";
import { strToU8, zipSync } from "fflate";

export async function sanitizedSnapshot(rootInput, allow) {
  if (
    !isAbsolute(rootInput) ||
    !Array.isArray(allow) ||
    !allow.length ||
    allow.length > 100
  )
    throw new Error("Choose a Git root and an explicit file list");
  const root = await realpath(rootInput);
  const git = (args) =>
    execFileSync("git", ["-c", "core.fsmonitor=false", ...args], {
      cwd: root,
      env: {
        PATH: process.env.PATH,
        HOME: root,
        GIT_CONFIG_GLOBAL: "/dev/null",
        GIT_CONFIG_NOSYSTEM: "1",
        GIT_TERMINAL_PROMPT: "0",
      },
      timeout: 4000,
      maxBuffer: 128 * 1024,
      stdio: ["ignore", "pipe", "pipe"],
    }).toString();
  if (git(["rev-parse", "--show-toplevel"]).trim() !== root)
    throw new Error("Choose the exact Git root");
  const results = Object.create(null);
  const included = [];
  for (const file of new Set(allow)) {
    if (
      typeof file !== "string" ||
      !/^[a-zA-Z0-9][a-zA-Z0-9._/-]{0,159}$/.test(file) ||
      file.split("/").some((x) => [".", "..", "", ".git"].includes(x)) ||
      isRestrictedPath(file) ||
      scrubText(file).text !== file
    )
      continue;
    if (!git(["ls-files", "--", file]).trim()) continue;
    let ignored = false;
    try {
      git(["check-ignore", "--no-index", "--", file]);
      ignored = true;
    } catch (error) {
      if (error.status !== 1)
        throw new Error("Ignore rules could not be checked");
    }
    if (ignored) continue;
    const full = join(root, file);
    const info = await lstat(full).catch(() => null);
    if (
      !info?.isFile() ||
      info.isSymbolicLink() ||
      info.nlink !== 1 ||
      info.size > 64 * 1024 ||
      (await realpath(full)) !== full
    )
      continue;
    const handle = await open(
      full,
      constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK,
    );
    try {
      const current = await handle.stat();
      if (
        !current.isFile() ||
        current.nlink !== 1 ||
        current.ino !== info.ino ||
        current.dev !== info.dev ||
        current.size > 64 * 1024
      )
        continue;
      const buffer = Buffer.alloc(64 * 1024 + 1);
      const { bytesRead } = await handle.read(buffer, 0, buffer.length, 0);
      if (bytesRead > 64 * 1024 || buffer.subarray(0, bytesRead).includes(0))
        continue;
      let text;
      try {
        text = new TextDecoder("utf-8", { fatal: true }).decode(
          buffer.subarray(0, bytesRead),
        );
      } catch {
        continue;
      }
      const safe = scrubSource(file, text);
      if (!safe) continue;
      results[file] = strToU8(safe.text);
      included.push(file);
    } finally {
      await handle.close();
    }
  }
  if (!included.length) throw new Error("No eligible text files were selected");
  return { archive: zipSync(results, { level: 6 }), included };
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(resolve(process.argv[1])).href
) {
  const [root, output, ...allow] = process.argv.slice(2);
  if (!root || !output || !allow.length)
    throw new Error(
      "Usage: npm run snapshot:local -- /absolute/git-root output.zip exact-file [exact-file...]",
    );
  const { archive, included } = await sanitizedSnapshot(root, allow);
  await writeFile(output, archive, { mode: 0o600, flag: "wx" });
  console.log(
    `Created a local ZIP containing ${included.length} selected text file(s). Review before sharing.`,
  );
}
