import { describe, it, expect } from 'vitest';
import {
  scrubText,
  containsSecret,
  isRestrictedPath,
  shannonEntropy,
  isHighEntropy,
  findFrameRedactions,
} from '../src/index.js';

// Fake secrets are assembled at runtime so no literal ever sits in the repo
// (GitHub push protection blocks realistic-looking keys, and rightly so).
const j = (...parts: string[]) => parts.join('');

const OPENAI = j('sk-', 'abcdefghijklmnopqrstuvwxyz123456');
const OPENAI_PROJ = j('sk-proj-', 'AbCdEfGhIjKlMnOpQrStUvWxYz0123456789');
const ANTHROPIC = j('sk-ant-', 'api03-AbCdEfGhIjKlMnOpQrStUvWx');
const GHP = j('ghp_', 'a1B2c3D4'.repeat(5));
const GH_FINE = j('github_pat_11ABCDEFG0', 'xY9_'.repeat(12));
const AWS = j('AKIA', 'IOSFODNN7EXAMPLE');
const AWS_SESSION = j('ASIA', 'IOSFODNN7EXAMPLE');
const JWT = j('eyJhbGciOiJIUzI1NiJ9', '.eyJzdWIiOiIxMjM0NTY3ODkwIn0', '.SflKxwRJSMeKKF2QT4fwpMeJf36POk6yJVadQssw5c');
const STRIPE = j('sk', '_live_', '4eC39HqLyjWDarjtT1zdp7dc');
const STRIPE_RK = j('rk', '_live_', '4eC39HqLyjWDarjtT1zdp7dc');
const SLACK = j('xoxb-', '123456789012-123456789012-AbCdEfGhIjKlMnOpQrStUvWx');
const GOOGLE = j('AIza', 'SyD4iE2xVSpk7LOpoyqTG1k1Td3E2vJ8k1c');

describe('named secret patterns', () => {
  it('redacts OpenAI keys', () => {
    const r = scrubText(`key is ${OPENAI} done`);
    expect(r.text).toBe('key is [REDACTED] done');
    expect(r.redactions[0]?.rule).toBe('openai-api-key');
  });

  it('redacts OpenAI project keys', () => {
    expect(containsSecret(OPENAI_PROJ)).toBe(true);
  });

  it('redacts Anthropic keys', () => {
    expect(containsSecret(ANTHROPIC)).toBe(true);
  });

  it('redacts GitHub PATs, old and fine-grained', () => {
    expect(containsSecret(GHP)).toBe(true);
    expect(containsSecret(GH_FINE)).toBe(true);
  });

  it('redacts AWS access key ids', () => {
    expect(containsSecret(`aws_access_key_id = ${AWS}`)).toBe(true);
    expect(containsSecret(AWS_SESSION)).toBe(true);
  });

  it('redacts JWTs', () => {
    const r = scrubText(`Bearer ${JWT}`);
    expect(r.text).toBe('Bearer [REDACTED]');
    expect(r.redactions[0]?.rule).toBe('jwt');
  });

  it('redacts Stripe live keys', () => {
    expect(containsSecret(STRIPE)).toBe(true);
    expect(containsSecret(STRIPE_RK)).toBe(true);
  });

  it('redacts Slack and Google keys', () => {
    expect(containsSecret(SLACK)).toBe(true);
    expect(containsSecret(GOOGLE)).toBe(true);
  });

  it('redacts PEM private key blocks', () => {
    const pem = '-----BEGIN RSA PRIVATE KEY-----\nMIIEowIBAAKCAQEA7\n-----END RSA PRIVATE KEY-----';
    const r = scrubText(`before\n${pem}\nafter`);
    expect(r.text).toBe('before\n[REDACTED]\nafter');
  });

  it('redacts emails, IPv4 addresses, and credentialed URIs', () => {
    expect(containsSecret('reach me at jose@example.com')).toBe(true);
    expect(containsSecret('host 192.168.1.42 open')).toBe(true);
    const redis = scrubText('url=redis://:pass@host:6379');
    expect(redis.text).toBe('url=[REDACTED]host:6379');
    expect(redis.redactions.some((r) => r.rule === 'uri-credentials')).toBe(true);
    expect(containsSecret('https://example.com/docs')).toBe(false);
    expect(containsSecret('https://github.com/arbonomous/VibeStream')).toBe(false);
  });

  it('supports extraRules with custom replacements and non-global patterns, plus skipRules', () => {
    const extra = scrubText('custom=VIBE_999111222 and VIBE_333444555', {
      extraRules: [
        {
          id: 'custom-vibe',
          description: 'Custom test pattern',
          pattern: /VIBE_\d{9}/,
          replacement: '[CUSTOM]',
        },
      ],
    });
    expect(extra.text).toBe('custom=[CUSTOM] and [CUSTOM]');
    expect(extra.redactions).toHaveLength(2);

    const skipped = scrubText(`email jose@example.com key ${OPENAI}`, {
      skipRules: ['email-address'],
    });
    expect(skipped.text).toBe('email jose@example.com key [REDACTED]');
  });

  it('does not flag ordinary prose', () => {
    const r = scrubText('the quick brown fox jumps over the lazy dog near Rio Vista Drive');
    expect(r.redactions).toHaveLength(0);
  });
});

describe('dotenv assignments', () => {
  it('masks only the value, keeps the variable name, and scrubs embedded URI credentials', () => {
    const r = scrubText(`DATABASE_URL=postgres://u:p@db:5432/app\nOPENAI_API_KEY=${OPENAI}`);
    expect(r.text).toContain('DATABASE_URL=[REDACTED]db:5432/app');
    expect(r.text).not.toContain('u:p');
    expect(r.text).toContain('OPENAI_API_KEY=[REDACTED]');
    expect(r.text).not.toContain(OPENAI);
  });

  it('ignores non-secret assignments', () => {
    expect(scrubText('NODE_ENV=production').redactions).toHaveLength(0);
  });
});

describe('entropy fallback', () => {
  const mystery = 'Xq7Lm9V2sK4pR8tN5wZ1yB6uD3fH0jGa';
  it('catches unknown-format high-entropy secrets', () => {
    const r = scrubText(`token: ${mystery}`);
    expect(r.redactions.some((x) => x.rule === 'high-entropy-string')).toBe(true);
    expect(r.text).toBe('token: [REDACTED]');
  });

  it('shannonEntropy: low for repeats, higher for random', () => {
    expect(shannonEntropy('aaaaaaaaaaaaaaaaaaaaaa')).toBe(0);
    expect(isHighEntropy('internationalization')).toBe(false);
    expect(isHighEntropy(mystery)).toBe(true);
  });
});

describe('workspace path guard', () => {
  it.each([
    '.env', '.env.local', '.env.production', 'config/.env',
    'certs/server.pem', 'keys/private.key', 'credentials.json',
    'id_rsa', 'id_ed25519.pub', '.ssh/config', '.SSH/config',
    '.AWS/credentials', 'C:\\Users\\dev\\.GNUPG\\secring.gpg',
    'app/secrets.yaml', '.npmrc', '.netrc', '.pgpass', 'store.p12', 'keys.jks',
  ])('blocks %s', (p) => {
    expect(isRestrictedPath(p)).toBe(true);
  });

  it.each([
    'src/index.ts', 'README.md', 'package.json', 'apps/web/app/page.tsx',
    'environment.ts', 'keyboard.tsx', 'monkey.ts',
  ])('allows %s', (p) => {
    expect(isRestrictedPath(p)).toBe(false);
  });
});

describe('frame redaction boxes', () => {
  it('masks the whole OCR word box containing a secret', () => {
    const boxes = [
      { text: 'safe', x: 0, y: 0, width: 40, height: 12 },
      { text: OPENAI, x: 50, y: 0, width: 220, height: 12 },
    ];
    const redactions = findFrameRedactions(boxes);
    expect(redactions).toHaveLength(1);
    expect(redactions[0]).toMatchObject({ x: 50, y: 0, width: 220, rule: 'openai-api-key' });
  });

  it('scrubbing is idempotent on already-masked text', () => {
    const once = scrubText(`token ${OPENAI}!`);
    const twice = scrubText(once.text);
    expect(twice.redactions).toHaveLength(0);
    expect(twice.text).toBe(once.text);
  });
});


it('coalesces overlapping matches before writing text so adjacent content stays intact', () => {
  const nested = `OPENAI_API_KEY=${ANTHROPIC} safe suffix`;
  expect(scrubText(nested).text).toBe('OPENAI_API_KEY=[REDACTED] safe suffix');
});
