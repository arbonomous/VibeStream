export { SECRET_RULES, ENV_ASSIGNMENT, DEFAULT_REPLACEMENT, type SecretRule } from './patterns.js';
export { shannonEntropy, isHighEntropy, ENTROPY_TOKEN, type EntropyOptions } from './entropy.js';
export { isRestrictedPath } from './paths.js';
export {
  scrubText,
  containsSecret,
  type Redaction,
  type ScrubResult,
  type ScrubOptions,
} from './scrub.js';
export { findFrameRedactions, type TextBox, type RedactionBox } from './frame.js';
