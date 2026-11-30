import crypto from 'node:crypto';

/*
 * Time-based one-time passwords (RFC 6238, SHA-1, 6 digits, 30-second steps) —
 * the format every authenticator app (Google Authenticator, Authy, 1Password…)
 * understands. Implemented with node:crypto so there is no extra dependency.
 */

const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
const STEP_SECONDS = 30;
const DIGITS = 6;

export function base32Encode(buffer) {
  let bits = 0;
  let value = 0;
  let out = '';
  for (const byte of buffer) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      out += ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) out += ALPHABET[(value << (5 - bits)) & 31];
  return out;
}

export function base32Decode(input) {
  const clean = input.toUpperCase().replace(/[\s=-]/g, '');
  let bits = 0;
  let value = 0;
  const out = [];
  for (const char of clean) {
    const index = ALPHABET.indexOf(char);
    if (index === -1) throw new Error('Invalid base32 character');
    value = (value << 5) | index;
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  return Buffer.from(out);
}

/** A new random 160-bit secret, base32-encoded for authenticator apps. */
export const generateTotpSecret = () => base32Encode(crypto.randomBytes(20));

/** The code for a given moment (defaults to now). */
export function totpCode(secret, time = Date.now()) {
  const counter = Math.floor(time / 1000 / STEP_SECONDS);
  const message = Buffer.alloc(8);
  message.writeBigUInt64BE(BigInt(counter));
  const hmac = crypto.createHmac('sha1', base32Decode(secret)).update(message).digest();
  const offset = hmac[hmac.length - 1] & 0x0f;
  const binary = hmac.readUInt32BE(offset) & 0x7fffffff;
  return String(binary % 10 ** DIGITS).padStart(DIGITS, '0');
}

/**
 * Checks a code, allowing one step of clock drift either way. Compares in
 * constant time so the check can't be timed.
 */
export function verifyTotp(secret, code, time = Date.now()) {
  const candidate = String(code ?? '').replace(/\s/g, '');
  if (!/^\d{6}$/.test(candidate)) return false;
  let match = false;
  for (const drift of [-1, 0, 1]) {
    const expected = totpCode(secret, time + drift * STEP_SECONDS * 1000);
    if (crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(candidate))) match = true;
  }
  return match;
}

/** The otpauth:// link an authenticator app reads from a QR code. */
export function otpauthUrl(secret, accountName, issuer = 'Nexlm') {
  const label = encodeURIComponent(`${issuer}:${accountName}`);
  const params = new URLSearchParams({ secret, issuer, algorithm: 'SHA1', digits: String(DIGITS), period: String(STEP_SECONDS) });
  return `otpauth://totp/${label}?${params}`;
}

/** Ten one-time recovery codes like "3f9a1-c07be". */
export const generateRecoveryCodes = (count = 10) =>
  Array.from({ length: count }, () => {
    const hex = crypto.randomBytes(5).toString('hex');
    return `${hex.slice(0, 5)}-${hex.slice(5)}`;
  });

export const normalizeRecoveryCode = (code) => String(code ?? '').trim().toLowerCase();
