import assert from "node:assert/strict";
import { mkdtemp, writeFile, symlink, rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { execFileSync } from "node:child_process";
import { unzipSync, strFromU8 } from "fflate";
import { sanitizedSnapshot } from "./sanitized-snapshot.mjs";
const root = await mkdtemp(join(tmpdir(), "vs-snapshot-fixture-"));
try {
  execFileSync("git", ["init", "-q"], { cwd: root });
  const fake = "sk-" + "TestFixture".repeat(4);
  for (const [file, text] of Object.entries({
    "public.txt": `allow ${fake}`,
    "config.ts":
      'export const cfg = { password: ("fixture two words" as const), port: 8080 };',
    "settings.json": JSON.stringify({
      port: 8080,
      nested: { apiKey: "fixture two words" },
    }),
    "broken.js": 'const token = "unfinished fixture',
    "broken.json": '{"apiKey": "unfinished',
    ".env": "fake fixture",
    "ignored.txt": "exclude ignored",
    "unselected.txt": "exclude unselected",
    ".gitignore": "ignored.txt\n",
  }))
    await writeFile(join(root, file), text);
  await symlink("unselected.txt", join(root, "link.txt"));
  execFileSync("git", ["add", "-f", "."], { cwd: root });
  const result = await sanitizedSnapshot(root, [
    "public.txt",
    "config.ts",
    "settings.json",
    "broken.js",
    "broken.json",
    ".env",
    "ignored.txt",
    "link.txt",
    "../outside",
    ".git/config",
  ]);
  assert.deepEqual(result.included, ["public.txt", "config.ts", "settings.json"]);
  const zip = unzipSync(result.archive);
  assert.deepEqual(Object.keys(zip), ["public.txt", "config.ts", "settings.json"]);
  assert.equal(strFromU8(zip["public.txt"]), "allow [REDACTED]");
  assert.ok(strFromU8(zip["config.ts"]).includes("[REDACTED]"));
  assert.ok(!strFromU8(zip["config.ts"]).includes("fixture two words"));
  assert.ok(strFromU8(zip["config.ts"]).includes("port: 8080"));
  assert.deepEqual(JSON.parse(strFromU8(zip["settings.json"])), {
    port: 8080,
    nested: { apiKey: "[REDACTED]" },
  });
  console.log(
    "PASS: local ZIP contains only explicit eligible files with detected secret masked; ignores/links/restricted and unselected paths excluded",
  );
} finally {
  await rm(root, { force: true, recursive: true });
}
