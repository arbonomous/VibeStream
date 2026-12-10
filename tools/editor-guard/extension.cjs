const vscode = require("vscode");
const {
  mkdirSync,
  mkdtempSync,
  writeFileSync,
  renameSync,
  rmSync,
} = require("node:fs");
const { realpath } = require("node:fs/promises");
const { join } = require("node:path");
const { randomUUID } = require("node:crypto");
const { allows } = require("./policy.cjs");
let session;
function evaluate() {
  const s = session;
  if (!s) return;
  const generation = ++s.generation;
  s.allowed = false;
  write(s);
  const editor = vscode.window.activeTextEditor;
  const doc = editor?.document;
  const local =
    vscode.window.state.focused &&
    doc?.uri.scheme === "file" &&
    !doc.isUntitled;
  if (local)
    void allows(s.root, doc.uri.fsPath)
      .then((safe) => {
        if (
          s === session &&
          generation === s.generation &&
          vscode.window.state.focused &&
          vscode.window.activeTextEditor === editor
        ) {
          s.allowed = safe;
          write(s);
        }
      })
      .catch(() => {});
}
function write(s) {
  const dest = join(s.directory, "focus.json");
  const next = join(s.directory, "pending");
  try {
    writeFileSync(
      next,
      JSON.stringify({
        session: s.id,
        generation: s.generation,
        safe: s.allowed,
        at: Date.now(),
      }),
      { mode: 0o600, flag: "wx" },
    );
    renameSync(next, dest);
  } catch {
    try {
      rmSync(dest, { force: true });
      rmSync(next, { force: true });
    } catch {}
  }
}
function deactivate() {
  if (!session) return;
  const s = session;
  session = undefined;
  s.allowed = false;
  write(s);
  clearInterval(s.timer);
  clearInterval(s.recheck);
  try {
    rmSync(s.directory, { recursive: true, force: true });
  } catch {}
}
function activate(context) {
  const allowEvent = () => evaluate();
  context.subscriptions.push(
    vscode.window.onDidChangeActiveTextEditor(allowEvent),
    vscode.window.onDidChangeWindowState(allowEvent),
    vscode.workspace.onDidChangeWorkspaceFolders(deactivate),
  );
  context.subscriptions.push(
    vscode.commands.registerCommand("vibestream.disableFocusGuard", deactivate),
  );
  context.subscriptions.push(
    vscode.commands.registerCommand("vibestream.enableFocusGuard", async () => {
      if (
        !vscode.workspace.isTrusted ||
        vscode.workspace.workspaceFolders?.length !== 1 ||
        vscode.workspace.workspaceFolders[0].uri.scheme !== "file" ||
        vscode.env.remoteName
      ) {
        vscode.window.showWarningMessage(
          "Focus Guard needs one trusted local Git workspace.",
        );
        return;
      }
      const selected = vscode.workspace.workspaceFolders[0].uri.fsPath;
      const choice = await vscode.window.showInformationMessage(
        "Send only local focused-file safety status to VibeStream? The extension does not read file contents or the clipboard.",
        "Enable",
      );
      if (choice !== "Enable") return;
      deactivate();
      const root = await realpath(selected);
      mkdirSync(context.globalStorageUri.fsPath, {
        recursive: true,
        mode: 0o700,
      });
      const base = await realpath(context.globalStorageUri.fsPath);
      const directory = mkdtempSync(join(base, "guard-"));
      const s = {
        root,
        directory,
        id: randomUUID(),
        allowed: false,
        generation: 0,
      };
      session = s;
      s.timer = setInterval(() => write(s), 100);
      // Revalidate ignored-file policy without restarting the generation when the result stays unchanged.
      s.recheck = setInterval(async () => {
        const editor = vscode.window.activeTextEditor;
        const generation = s.generation;
        const safe =
          vscode.window.state.focused &&
          editor?.document.uri.scheme === "file" &&
          (await allows(s.root, editor.document.uri.fsPath));
        if (
          s === session &&
          generation === s.generation &&
          !!safe !== s.allowed
        ) {
          s.generation++;
          s.allowed = !!safe;
          write(s);
        }
      }, 500);
      evaluate();
      const file = join(directory, "focus.json");
      await vscode.window.showInformationMessage(
        `Focus Guard enabled. Configure the Broadcaster with this local file: ${file}`,
      );
    }),
  );
}
module.exports = { activate, deactivate };
