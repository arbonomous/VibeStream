/**
 * Named secret-pattern rules.
 *
 * These exact patterns are mirrored in Rust (apps/desktop-companion/src-tauri)
 * so the desktop capture pipeline and every TypeScript consumer detect the
 * same secrets. Keep the two copies in sync when editing.
 */
export interface SecretRule {
  /** Stable machine id, surfaced in redaction metadata and logs. */
  id: string;
  description: string;
  pattern: RegExp;
  /** Replacement text. Defaults to "[REDACTED]". */
  replacement?: string;
}

export const DEFAULT_REPLACEMENT = '[REDACTED]';

export const SECRET_RULES: SecretRule[] = [
  {
    id: 'openai-api-key',
    description: 'OpenAI API key (sk-..., sk-proj-...)',
    pattern: /\bsk-(?:proj-)?[A-Za-z0-9_-]{20,}\b/g,
  },
  {
    id: 'anthropic-api-key',
    description: 'Anthropic API key (sk-ant-...)',
    pattern: /\bsk-ant-[A-Za-z0-9_-]{20,}\b/g,
  },
  {
    id: 'github-token',
    description: 'GitHub token (ghp_/gho_/ghu_/ghs_/ghr_ or github_pat_)',
    pattern: /\b(?:gh[pousr]_[A-Za-z0-9]{36,255}|github_pat_[A-Za-z0-9_]{22,255})\b/g,
  },
  {
    id: 'aws-access-key-id',
    description: 'AWS access key id (AKIA/ASIA/ABIA/ACCA...)',
    pattern: /\b(?:AKIA|ASIA|ABIA|ACCA)[0-9A-Z]{16}\b/g,
  },
  {
    id: 'jwt',
    description: 'JSON Web Token (header.payload.signature)',
    pattern: /\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{2,}\b/g,
  },
  {
    id: 'stripe-key',
    description: 'Stripe secret/restricted key (sk_live/rk_live/test)',
    pattern: /\b[rs]k_(?:live|test)_[0-9A-Za-z]{16,}\b/g,
  },
  {
    id: 'slack-token',
    description: 'Slack token (xoxb/xoxp/xoxa/xoxr/xoxs)',
    pattern: /\bxox[baprs]-[0-9A-Za-z-]{10,}\b/g,
  },
  {
    id: 'google-api-key',
    description: 'Google API key (AIza...)',
    pattern: /\bAIza[0-9A-Za-z_-]{35}\b/g,
  },
  {
    id: 'private-key-block',
    description: 'PEM private key block',
    pattern:
      /-----BEGIN (?:RSA |EC |OPENSSH |DSA |ENCRYPTED )?PRIVATE KEY(?: BLOCK)?-----[\s\S]*?-----END (?:RSA |EC |OPENSSH |DSA |ENCRYPTED )?PRIVATE KEY(?: BLOCK)?-----/g,
  },
  {
    id: 'uri-credentials',
    description: 'URI with embedded username/password credentials',
    pattern: /[A-Za-z][A-Za-z0-9+.-]*:\/\/[^/\s:@]*:[^/\s@]+@/g,
  },
  {
    id: 'email-address',
    description: 'Email address (privacy mask on frames)',
    pattern: /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g,
  },
  {
    id: 'ipv4-address',
    description: 'IPv4 address (privacy mask on frames)',
    pattern: /\b(?:(?:25[0-5]|2[0-4]\d|1?\d?\d)\.){3}(?:25[0-5]|2[0-4]\d|1?\d?\d)\b/g,
  },
];

/**
 * Assignment-form rule: SECRET_NAME=value (dotenv style). Only the VALUE is
 * redacted so viewers still see which variable exists. Name must end in a
 * suspicious suffix so `NODE_ENV=production` is not touched.
 */
export const ENV_ASSIGNMENT =
  /\b([A-Za-z_][A-Za-z0-9_]*(?:API_KEY|ACCESS_KEY|SECRET_KEY|SECRET|TOKEN|PASSWORD|PASSWD|PWD|PRIVATE_KEY|CREDENTIALS))=(\S+)/g;
