import bcrypt from 'bcryptjs';
import QRCode from 'qrcode';
import { sha256 } from '../lib/crypto.js';
import { AppError, unauthorized, unprocessable } from '../lib/errors.js';
import { logger } from '../lib/logger.js';
import { prisma } from '../lib/prisma.js';
import { decryptSecret, encryptSecret } from '../lib/secrets.js';
import {
  generateRecoveryCodes,
  generateTotpSecret,
  normalizeRecoveryCode,
  otpauthUrl,
  verifyTotp,
} from '../lib/totp.js';
import { signAccessToken } from '../middleware/auth.js';

const twoFactorSelect = { id: true, email: true, role: true, totpSecret: true, totpEnabledAt: true, totpRecoveryCodes: true };

const loadTwoFactor = (userId) => prisma.user.findUnique({ where: { id: userId }, select: twoFactorSelect });

/**
 * Checks a code from an authenticator app, or a one-time recovery code
 * (which is used up). `record` needs the two-factor fields.
 */
export async function verifySecondFactor(record, code) {
  if (!record?.totpSecret || !code) return false;
  if (verifyTotp(decryptSecret(record.totpSecret), code)) return true;

  const hash = sha256(normalizeRecoveryCode(code));
  if (!record.totpRecoveryCodes?.includes(hash)) return false;

  await prisma.user.update({
    where: { id: record.id },
    data: { totpRecoveryCodes: record.totpRecoveryCodes.filter((h) => h !== hash) },
  });
  logger.warn('Recovery code used', { userId: record.id, remaining: record.totpRecoveryCodes.length - 1 });
  return true;
}

/** Starts setup: a fresh secret (stored encrypted, not active yet) and its QR code. */
export async function setupTwoFactor(user) {
  const record = await loadTwoFactor(user.id);
  if (record.totpEnabledAt) throw new AppError(409, 'Two-factor authentication is already on', 'TWO_FACTOR_ENABLED');

  const secret = generateTotpSecret();
  await prisma.user.update({ where: { id: user.id }, data: { totpSecret: encryptSecret(secret) } });

  const url = otpauthUrl(secret, record.email);
  return { secret, otpauthUrl: url, qrCode: await QRCode.toDataURL(url, { margin: 1, width: 240 }) };
}

/**
 * Confirms setup with a code from the app, turns 2FA on and returns the
 * one-time recovery codes (shown once) plus a session that counts as 2FA.
 */
export async function enableTwoFactor(user, { code }) {
  const record = await loadTwoFactor(user.id);
  if (record.totpEnabledAt) throw new AppError(409, 'Two-factor authentication is already on', 'TWO_FACTOR_ENABLED');
  if (!record.totpSecret) throw unprocessable('Start two-factor setup first', 'TWO_FACTOR_NOT_STARTED');
  if (!verifyTotp(decryptSecret(record.totpSecret), code)) {
    throw unprocessable("That code isn't right. Check your phone's clock and try the newest code.", 'INVALID_2FA_CODE');
  }

  const recoveryCodes = generateRecoveryCodes();
  await prisma.user.update({
    where: { id: user.id },
    data: { totpEnabledAt: new Date(), totpRecoveryCodes: recoveryCodes.map((c) => sha256(c)) },
  });
  logger.info('Two-factor authentication enabled', { userId: user.id });

  return { recoveryCodes, token: signAccessToken(record, { mfa: true }) };
}

/** Turns 2FA off. Needs the password and a current code (or a recovery code). */
export async function disableTwoFactor(user, { password, code }) {
  const record = await prisma.user.findUnique({
    where: { id: user.id },
    select: { ...twoFactorSelect, passwordHash: true },
  });
  if (!record.totpEnabledAt) throw new AppError(409, 'Two-factor authentication is already off', 'TWO_FACTOR_DISABLED');
  if (!(await bcrypt.compare(password, record.passwordHash))) {
    throw unauthorized('Incorrect password', 'INVALID_CREDENTIALS');
  }
  if (!(await verifySecondFactor(record, code))) {
    throw unauthorized("That code isn't right", 'INVALID_2FA_CODE');
  }

  await prisma.user.update({
    where: { id: user.id },
    data: { totpSecret: null, totpEnabledAt: null, totpRecoveryCodes: [] },
  });
  logger.warn('Two-factor authentication disabled', { userId: user.id });
  return { token: signAccessToken(record) };
}
