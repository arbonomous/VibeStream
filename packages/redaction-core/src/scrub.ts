import { SECRET_RULES, ENV_ASSIGNMENT, DEFAULT_REPLACEMENT, type SecretRule } from './patterns.js';
import { ENTROPY_TOKEN, isHighEntropy, type EntropyOptions } from './entropy.js';

export interface Redaction {
  /** Rule id, or "high-entropy-string" / "env-assignment". */
  rule: string;
  /** Start offset in the ORIGINAL input. */
  start: number;
  /** End offset in the ORIGINAL input (exclusive). */
  end: number;
  /** The exact text that was masked (never log this in production telemetry). */
  match: string;
}

export interface ScrubResult {
  text: string;
  redactions: Redaction[];
}

export interface ScrubOptions extends EntropyOptions {
  /** Extra rules to apply on top of the built-ins. */
  extraRules?: SecretRule[];
  /** Rule ids to skip (e.g. ["email-address"] for prompt feeds). */
  skipRules?: string[];
  /** Disable the high-entropy fallback detector. */
  disableEntropy?: boolean;
  /** Disable dotenv assignment value masking. */
  disableEnvAssignment?: boolean;
}

function collect(input: string, options: ScrubOptions): Redaction[] {
  const redactions: Redaction[] = [];
  const skip = new Set(options.skipRules ?? []);
  const rules = [...SECRET_RULES, ...(options.extraRules ?? [])];

  for (const rule of rules) {
    if (skip.has(rule.id)) continue;
    const pattern = rule.pattern.global
      ? rule.pattern
      : new RegExp(rule.pattern.source, `${rule.pattern.flags}g`);
    pattern.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = pattern.exec(input)) !== null) {
      redactions.push({ rule: rule.id, start: m.index, end: m.index + m[0].length, match: m[0] });
      if (m[0].length === 0) pattern.lastIndex++;
    }
  }

  if (!options.disableEnvAssignment) {
    ENV_ASSIGNMENT.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = ENV_ASSIGNMENT.exec(input)) !== null) {
      const value = m[2];
      if (!value) continue;
      const start = m.index + m[0].length - value.length;
      redactions.push({ rule: 'env-assignment', start, end: m.index + m[0].length, match: value });
    }
  }

  if (!options.disableEntropy) {
    ENTROPY_TOKEN.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = ENTROPY_TOKEN.exec(input)) !== null) {
      const token = m[0];
      const start = m.index;
      const end = start + token.length;
      const overlaps = redactions.some((r) => start < r.end && end > r.start);
      if (!overlaps && isHighEntropy(token, options)) {
        redactions.push({ rule: 'high-entropy-string', start, end, match: token });
      }
    }
  }

  return redactions.sort((a, b) => a.start - b.start);
}

/**
 * Replace every detected secret with its replacement marker. Redactions are
 * applied right-to-left so offsets stay valid against the original string.
 */
export function scrubText(input: string, options: ScrubOptions = {}): ScrubResult {
  const redactions = collect(input, options);
  let text = input;
  const rulesById = new Map(
    [...SECRET_RULES, ...(options.extraRules ?? [])].map((r) => [r.id, r]),
  );
  const merged: Array<{ start: number; end: number; rule: string }> = [];
  for (const hit of redactions) {
    const previous = merged[merged.length - 1];
    if (previous && hit.start < previous.end) {
      if (hit.end > previous.end) previous.end = hit.end;
    } else merged.push({ start: hit.start, end: hit.end, rule: hit.rule });
  }
  for (const r of merged.reverse()) {
    const replacement = rulesById.get(r.rule)?.replacement ?? DEFAULT_REPLACEMENT;
    text = text.slice(0, r.start) + replacement + text.slice(r.end);
  }
  return { text, redactions };
}

/** Convenience: true when scrubText would change the input. */
export function containsSecret(input: string, options: ScrubOptions = {}): boolean {
  return collect(input, options).length > 0;
}
