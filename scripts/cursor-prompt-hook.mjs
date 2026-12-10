// Cursor beforeSubmitPrompt adapter. The only shareable input is the text
// following an explicit first-line marker. It never controls Cursor itself.
import { isAbsolute } from "node:path";
import { realpath } from "node:fs/promises";
import { scrubText } from "@vibestream/redaction-core";
import { appendEvent, exactGitRoot } from "./workspace-event.mjs";
const FLAG = "[vibestream-share]";
async function run() {
  const [mode, selected, extra] = process.argv.slice(2);
  if (mode !== "--workspace" || extra || !selected || !isAbsolute(selected))
    return;
  const chunks = [];
  let size = 0;
  for await (const chunk of process.stdin) {
    size += chunk.length;
    if (size > 64 * 1024) return;
    chunks.push(chunk);
  }
  const candidate = JSON.parse(
    new TextDecoder("utf-8", { fatal: true }).decode(Buffer.concat(chunks)),
  );
  if (
    candidate?.hook_event_name !== "beforeSubmitPrompt" ||
    typeof candidate.prompt !== "string" ||
    !Array.isArray(candidate.workspace_roots) ||
    candidate.workspace_roots.length !== 1 ||
    !isAbsolute(candidate.workspace_roots[0])
  )
    return;
  const lines = candidate.prompt.split(/\r?\n/);
  if (lines.shift() !== FLAG || !lines.length) return;
  // Mixed events (e.g. prompt plus attached files) are deliberately withheld.
  if (
    candidate.attachments !== undefined &&
    (!Array.isArray(candidate.attachments) || candidate.attachments.length)
  )
    return;
  const configured = await exactGitRoot(selected);
  if (configured !== (await realpath(candidate.workspace_roots[0]))) return;
  const text = scrubText(lines.join("\n")).text.trim().slice(0, 1400);
  if (!text) return;
  const model =
    typeof candidate.model === "string"
      ? scrubText(candidate.model).text.trim().slice(0, 40)
      : "";
  await appendEvent(configured, {
    type: "prompt",
    text,
    model: model || "Cursor",
  });
}
try {
  await run();
} catch {
  /* No persistence or logs when input does not meet the local policy. */
}
process.stdout.write('{"continue":true}\n');
