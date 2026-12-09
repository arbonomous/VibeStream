/** Shannon entropy helpers for catching secrets no regex knows about. */

export function shannonEntropy(value: string): number {
  if (value.length === 0) return 0;
  const counts = new Map<string, number>();
  for (const ch of value) counts.set(ch, (counts.get(ch) ?? 0) + 1);
  let entropy = 0;
  for (const count of counts.values()) {
    const p = count / value.length;
    entropy -= p * Math.log2(p);
  }
  return entropy;
}

export interface EntropyOptions {
  /** Bits per character above which a token counts as a secret. Default 4.5. */
  threshold?: number;
  /** Minimum token length to consider. Default 20. */
  minLength?: number;
}

/** Candidate tokens: long unbroken runs of base64/hex-ish characters. */
export const ENTROPY_TOKEN = /[A-Za-z0-9+/=_-]{20,}/g;

export function isHighEntropy(value: string, options: EntropyOptions = {}): boolean {
  const threshold = options.threshold ?? 4.5;
  const minLength = options.minLength ?? 20;
  if (value.length < minLength) return false;
  return shannonEntropy(value) >= threshold;
}
