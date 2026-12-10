const path = require("node:path");
const { lstat, realpath } = require("node:fs/promises");
const { execFile } = require("node:child_process");
const { promisify } = require("node:util");
const git = promisify(execFile);
const restricted =
  /(^|\/)(?:\.git|\.ssh|\.gnupg|\.aws|\.env(?:\..*)?|\.envrc|[^/]*\.(?:pem|key|p12|pfx|keystore|jks)|credentials[^/]*|secrets?[^/]*|id_(?:rsa|dsa|ecdsa|ed25519)(?:\.pub)?|\.npmrc|\.netrc|\.pgpass)(\/|$)/i;
async function allows(root, file) {
  if (!file || !path.isAbsolute(file)) return false;
  const rel = path.relative(root, file).split(path.sep).join("/");
  if (
    !rel ||
    rel === ".." ||
    rel.startsWith("../") ||
    path.isAbsolute(rel) ||
    restricted.test(rel) ||
    /[\r\n\0]/.test(rel)
  )
    return false;
  try {
    const stat = await lstat(file);
    if (!stat.isFile() || stat.nlink !== 1 || file !== (await realpath(file)))
      return false;
    const options = {
      cwd: root,
      timeout: 400,
      maxBuffer: 4096,
      env: {
        PATH: process.env.PATH,
        HOME: root,
        GIT_CONFIG_NOSYSTEM: "1",
        GIT_CONFIG_GLOBAL: "/dev/null",
        GIT_OPTIONAL_LOCKS: "0",
        GIT_TERMINAL_PROMPT: "0",
      },
    };
    const project = await git(
      "git",
      ["-c", "core.fsmonitor=false", "rev-parse", "--show-toplevel"],
      options,
    );
    if (project.stdout.trim() !== root) return false;
    try {
      await git(
        "git",
        ["-c", "core.fsmonitor=false", "check-ignore", "--no-index", "--", rel],
        options,
      );
      return false;
    } catch (error) {
      return error.code === 1 && !error.killed;
    }
  } catch {
    return false;
  }
}
module.exports = { allows };
