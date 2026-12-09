import { scrubText } from "@vibestream/redaction-core";

/** Payload builders for the telemetry sidecar. All text scrubbed before send. */
export function promptPayload(model: string, text: string) {
  return {
    id: crypto.randomUUID(),
    at: new Date().toISOString(),
    model,
    text: scrubText(text).text,
  };
}

export function diffPayload(file: string, patch: string) {
  const clean = scrubText(patch).text;
  return {
    id: crypto.randomUUID(),
    at: new Date().toISOString(),
    file,
    added: clean.split("\n").filter((l) => l.startsWith("+")).length,
    removed: clean.split("\n").filter((l) => l.startsWith("-")).length,
    patch: clean,
  };
}
