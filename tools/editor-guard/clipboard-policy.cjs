// Conservative pattern-only test for opt-in paste commands, with a hard size cap.
const patterns = [
  /\b(?:sk-(?:proj-|ant-)?[\w-]{20,}|gh[pousr]_[\da-z]{36,}|github_pat_[\w]{22,})\b/i,
  /\b(?:AKIA|ASIA|ABIA|ACCA)[0-9A-Z]{16}\b/,
  /\beyJ[\w-]{8,}\.[\w-]{8,}\.[\w-]{2,}\b/,
  /-----BEGIN [A-Z ]*PRIVATE KEY-----/,
  /\b(?:password|secret|api[_-]?key|token)\s*[:=]\s*[^\s]{8,}/i,
  /\b[\w.%+-]+@[\w.-]+\.[a-z]{2,}\b/i,
  /\b(?:\d{1,3}\.){3}\d{1,3}\b/,
];
function unsafePaste(value) {
  return (
    typeof value !== "string" ||
    value.length > 64 * 1024 ||
    patterns.some((pattern) => pattern.test(value))
  );
}
module.exports = { unsafePaste };
