const { test } = require("node:test");
const assert = require("node:assert/strict");
const {
  mkdtemp,
  realpath,
  readFile,
  rm,
  writeFile,
} = require("node:fs/promises");
const { tmpdir } = require("node:os");
const { join } = require("node:path");
const { execFileSync } = require("node:child_process");
const Module = require("node:module");
const { setTimeout: delay } = require("node:timers/promises");

test("paste is opt-in, scanned locally, blocked before editor writes, and holds the focus signal", async () => {
  const temp = await realpath(await mkdtemp(join(tmpdir(), "vs-editor-mock-")));
  const file = join(temp, "fixture.ts");
  execFileSync("git", ["init", "-q", temp]);
  await writeFile(file, "synthetic");
  const commands = new Map();
  const edited = [];
  let focusFile;
  let clipboard;
  let reads = 0;
  const editor = {
    document: { uri: { scheme: "file", fsPath: file } },
    selections: [{}],
    edit: async (cb) => cb({ replace: (_, value) => edited.push(value) }),
  };
  const api = {
    workspace: {
      isTrusted: true,
      workspaceFolders: [{ uri: { scheme: "file", fsPath: temp } }],
      onDidChangeWorkspaceFolders() {},
    },
    env: {
      clipboard: {
        readText: async () => {
          reads++;
          return clipboard;
        },
      },
    },
    window: {
      state: { focused: true },
      activeTextEditor: editor,
      onDidChangeActiveTextEditor() {},
      onDidChangeWindowState() {},
      showWarningMessage() {},
      showInformationMessage: async (msg, action) => {
        if (action) return action;
        focusFile = msg.split(": ").at(-1);
      },
    },
    commands: {
      registerCommand: (name, cb) => commands.set(name, cb),
      executeCommand: async () => {},
    },
  };
  const old = Module._load;
  let ext;
  try {
    Module._load = function (id, ...args) {
      return id === "vscode" ? api : old.call(this, id, ...args);
    };
    ext = require("./extension.cjs");
  } finally {
    Module._load = old;
  }
  try {
    ext.activate({
      globalStorageUri: { fsPath: join(temp, "private") },
      subscriptions: [],
    });
    await commands.get("vibestream.enableFocusGuard")();
    const read = async () => JSON.parse(await readFile(focusFile, "utf8"));
    for (let i = 0; i < 20 && !(await read()).safe; i++) await delay(20);
    assert.equal((await read()).safe, true);
    await commands.get("vibestream.guardedPaste")();
    assert.equal(reads, 0);
    await commands.get("vibestream.enablePasteGuard")();
    clipboard = "AKIAIOSFODNN7EXAMPLE";
    await commands.get("vibestream.guardedPaste")();
    assert.equal(reads, 1);
    assert.deepEqual(edited, []);
    const held = await read();
    assert.equal(held.safe, false);
    assert.ok(!JSON.stringify(held).includes(clipboard));
    await delay(100);
    assert.equal((await read()).safe, false);
    clipboard = "ordinary fixture";
    await commands.get("vibestream.guardedPaste")();
    assert.deepEqual(edited, [clipboard]);
    assert.equal((await read()).safe, false);
  } finally {
    ext.deactivate();
    await rm(temp, { recursive: true, force: true });
  }
});
