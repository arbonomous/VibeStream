/**
 * File & Workspace Guard rules: paths a streamer should never broadcast.
 * Mirrored in Rust for the desktop file watcher.
 */

const RESTRICTED_BASENAMES: RegExp[] = [
  /^\.env(?:\..+)?$/i, // .env, .env.local, .env.production...
  /^\.envrc$/i,
  /\.pem$/i,
  /\.key$/i,
  /\.p12$/i,
  /\.pfx$/i,
  /\.keystore$/i,
  /\.jks$/i,
  /^credentials?(?:\..+)?$/i, // credentials, credentials.json...
  /^secrets?(?:\..+)?$/i, // secret, secrets.yaml...
  /^id_(?:rsa|dsa|ecdsa|ed25519)(?:\.pub)?$/i,
  /^\.npmrc$/i,
  /^\.netrc$/i,
  /^\.pgpass$/i,
  /^\.aws\/credentials$/i,
];

const RESTRICTED_SEGMENTS = new Set(['.ssh', '.gnupg', '.aws']);

export function isRestrictedPath(path: string): boolean {
  const normalized = path.replace(/\\/g, '/');
  const segments = normalized.split('/').filter(Boolean);
  const basename = segments[segments.length - 1] ?? '';
  if (segments.some((seg) => RESTRICTED_SEGMENTS.has(seg))) return true;
  return RESTRICTED_BASENAMES.some((re) => re.test(basename));
}
