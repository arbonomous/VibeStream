// Conservative pattern and entropy test for opt-in paste commands, with a hard size cap.
const patterns = [
  /\b(?:sk-(?:proj-|ant-)?[\w-]{20,}|gh[pousr]_[\da-z]{36,}|github_pat_[\w]{22,})\b/i,
  /\b(?:AKIA|ASIA|ABIA|ACCA)[0-9A-Z]{16}\b/,
  /\beyJ[\w-]{8,}\.[\w-]{8,}\.[\w-]{2,}\b/,
  /\b[rs]k_(?:live|test)_[0-9A-Za-z]{16,}\b/,
  /\bxox[baprs]-[0-9A-Za-z-]{10,}\b/,
  /\bAIza[0-9A-Za-z_-]{35}\b/,
  /-----BEGIN [A-Z ]*PRIVATE KEY(?: BLOCK)?-----/,
  /[A-Za-z][A-Za-z0-9+.-]*:\/\/[^/\s:@]*:[^/\s@]+@/,
  /\b(?:password|secret|api[_-]?key|token)\s*[:=]\s*[^\s]{8,}/i,
  /\b[\w.%+-]+@[\w.-]+\.[a-z]{2,}\b/i,
  /\b(?:\d{1,3}\.){3}\d{1,3}\b/,
];
const ENTROPY_TOKEN = /[A-Za-z0-9+/=_-]{20,}/g;
function shannonEntropy(text) {
  if (!text.length) return 0;
  const counts = new Map();
  for (const ch of text) counts.set(ch, (counts.get(ch) ?? 0) + 1);
  let entropy = 0;
  for (const count of counts.values()) {
    const p = count / text.length;
    entropy -= p * Math.log2(p);
  }
  return entropy;
}
function hasHighEntropy(value) {
  ENTROPY_TOKEN.lastIndex = 0;
  let match;
  while ((match = ENTROPY_TOKEN.exec(value)) !== null) {
    if (shannonEntropy(match[0]) >= 4.5) return true;
  }
  return false;
}
function unsafePaste(value) {
  return (
    typeof value !== "string" ||
    value.length > 64 * 1024 ||
    patterns.some((pattern) => pattern.test(value)) ||
    hasHighEntropy(value)
  );
}
module.exports = { unsafePaste };
