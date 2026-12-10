import {
  cpSync,
  copyFileSync,
  chmodSync,
  mkdtempSync,
  mkdirSync,
  readFileSync,
  rmSync,
  realpathSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const tauri = resolve(root, "apps/desktop-companion/src-tauri");
const runtime = resolve(tauri, "runtime");
const stage = mkdtempSync(join(tmpdir(), "vibestream-runtime-"));
const [nodeMajor, nodeMinor] = process.versions.node.split(".").map(Number);
if (nodeMajor < 22 || (nodeMajor === 22 && nodeMinor < 12))
  throw new Error(
    "Use Node.js 22.12 or later to prepare the broadcaster runtime",
  );
try {
  // Use the checked-in workspace lock and install only this workspace's
  // production dependencies. No user settings or shell environment files.
  for (const workspace of [
    "apps/desktop-companion",
    "apps/web",
    "apps/realtime",
    "packages/redaction-core",
    "packages/rooms",
  ]) {
    mkdirSync(join(stage, workspace), { recursive: true });
    copyFileSync(
      join(root, workspace, "package.json"),
      join(stage, workspace, "package.json"),
    );
  }
  for (const file of ["package.json", "package-lock.json"])
    copyFileSync(join(root, file), join(stage, file));
  execFileSync(
    "npm",
    [
      "ci",
      "--omit=dev",
      "--ignore-scripts",
      "--no-audit",
      "--no-fund",
      "-w",
      "apps/desktop-companion",
      "-w",
      "packages/redaction-core",
    ],
    { cwd: stage, stdio: "inherit" },
  );
  rmSync(runtime, { force: true, recursive: true });
  mkdirSync(runtime);
  copyFileSync(realpathSync(process.execPath), join(runtime, "node"));
  chmodSync(join(runtime, "node"), 0o755);
  copyFileSync(
    join(tauri, "publish-helper.mjs"),
    join(runtime, "publish-helper.mjs"),
  );
  copyFileSync(
    join(tauri, "workspace-sidecar.mjs"),
    join(runtime, "workspace-sidecar.mjs"),
  );
  copyFileSync(
    join(tauri, "replay-recorder.mjs"),
    join(runtime, "replay-recorder.mjs"),
  );
  copyFileSync(
    join(tauri, "recording-tail.mjs"),
    join(runtime, "recording-tail.mjs"),
  );
  copyFileSync(
    join(tauri, "local-audio.mjs"),
    join(runtime, "local-audio.mjs"),
  );
  copyFileSync(
    join(tauri, "live-microphone.mjs"),
    join(runtime, "live-microphone.mjs"),
  );
  copyFileSync(
    join(tauri, "publisher-ipc.mjs"),
    join(runtime, "publisher-ipc.mjs"),
  );
  const modules = join(stage, "node_modules");
  cpSync(modules, join(runtime, "node_modules"), {
    recursive: true,
    filter: (path) => !["@vibestream", ".bin"].includes(path.split("/").at(-1)),
  });
  const core = join(runtime, "node_modules/@vibestream/redaction-core");
  mkdirSync(core, { recursive: true });
  copyFileSync(
    join(root, "packages/redaction-core/package.json"),
    join(core, "package.json"),
  );
  cpSync(join(root, "packages/redaction-core/dist"), join(core, "dist"), {
    recursive: true,
  });
  execFileSync(
    join(runtime, "node"),
    [
      "--input-type=module",
      "-e",
      "await import('@livekit/rtc-node'); await import('pngjs'); await import('ws'); await import('@vibestream/redaction-core/source');",
    ],
    { cwd: runtime, stdio: "inherit" },
  );
  const version = JSON.parse(
    readFileSync(join(root, "apps/desktop-companion/package.json"), "utf8"),
  ).version;
  console.log(
    `VibeStream ${version} runtime verified for ${process.platform}/${process.arch}`,
  );
} finally {
  rmSync(stage, { recursive: true, force: true });
}
