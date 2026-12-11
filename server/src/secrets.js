// Random secrets for mod API keys and player link tokens. Only the hash is stored; the plaintext is shown once.
import crypto from 'node:crypto';

// A fast hash (SHA-256) is right here because the secret is long and random (192 bits), so there is
// nothing to guess. Passwords need a slow hash because people pick guessable ones; these are not chosen by anyone.
export const hashSecret = (plaintext) => crypto.createHash('sha256').update(plaintext).digest('hex');

// kind is 'modkey' or 'link'. 24 random bytes = 192 bits; base64url makes them 32 URL-safe characters.
export function newSecret(kind) {
  const plaintext = `${kind}_${crypto.randomBytes(24).toString('base64url')}`;
  // The prefix (kind, underscore, 6 characters) is safe to show later so an owner can tell keys apart.
  return { plaintext, hash: hashSecret(plaintext), prefix: plaintext.slice(0, kind.length + 7) };
}
