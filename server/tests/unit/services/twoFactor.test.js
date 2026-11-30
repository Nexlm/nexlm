import bcrypt from 'bcryptjs';
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../../src/lib/prisma.js', () => ({ prisma: { user: { findUnique: vi.fn(), update: vi.fn() } } }));

const { prisma } = await import('../../../src/lib/prisma.js');
const { encryptSecret, decryptSecret } = await import('../../../src/lib/secrets.js');
const { sha256 } = await import('../../../src/lib/crypto.js');
const { generateTotpSecret, totpCode } = await import('../../../src/lib/totp.js');
const { verifyAccessToken } = await import('../../../src/middleware/auth.js');
const { disableTwoFactor, enableTwoFactor, setupTwoFactor, verifySecondFactor } = await import(
  '../../../src/services/twoFactor.service.js'
);
const { login } = await import('../../../src/services/auth.service.js');

const SECRET = generateTotpSecret();
const PASSWORD_HASH = bcrypt.hashSync('Passw0rd!', 4);

const user = (overrides = {}) => ({
  id: 'usr_1',
  email: 'ada@example.com',
  role: 'ADMIN',
  status: 'ACTIVE',
  totpSecret: encryptSecret(SECRET),
  totpEnabledAt: new Date(),
  totpRecoveryCodes: [sha256('aaaaa-bbbbb'), sha256('ccccc-ddddd')],
  passwordHash: PASSWORD_HASH,
  ...overrides,
});

beforeEach(() => {
  vi.clearAllMocks();
  prisma.user.update.mockResolvedValue({});
});

describe('setupTwoFactor', () => {
  it('stores a new secret encrypted and returns it with a QR code', async () => {
    prisma.user.findUnique.mockResolvedValue(user({ totpSecret: null, totpEnabledAt: null }));

    const result = await setupTwoFactor({ id: 'usr_1' });

    expect(result.secret).toMatch(/^[A-Z2-7]{32}$/);
    expect(result.otpauthUrl).toContain(`secret=${result.secret}`);
    expect(result.qrCode).toMatch(/^data:image\/png;base64,/);
    const stored = prisma.user.update.mock.calls[0][0].data.totpSecret;
    expect(stored).not.toContain(result.secret);
    expect(decryptSecret(stored)).toBe(result.secret);
  });

  it('refuses when two-factor is already on', async () => {
    prisma.user.findUnique.mockResolvedValue(user());
    await expect(setupTwoFactor({ id: 'usr_1' })).rejects.toMatchObject({ status: 409 });
  });
});

describe('enableTwoFactor', () => {
  beforeEach(() => prisma.user.findUnique.mockResolvedValue(user({ totpEnabledAt: null, totpRecoveryCodes: [] })));

  it('turns it on with a valid code and returns recovery codes once', async () => {
    const { recoveryCodes, token } = await enableTwoFactor({ id: 'usr_1' }, { code: totpCode(SECRET) });

    expect(recoveryCodes).toHaveLength(10);
    const { data } = prisma.user.update.mock.calls[0][0];
    expect(data.totpEnabledAt).toBeInstanceOf(Date);
    expect(data.totpRecoveryCodes).toEqual(recoveryCodes.map((c) => sha256(c)));
    expect(verifyAccessToken(token)).toMatchObject({ sub: 'usr_1', mfa: true });
  });

  it('rejects a wrong code', async () => {
    await expect(enableTwoFactor({ id: 'usr_1' }, { code: '000000' })).rejects.toMatchObject({ code: 'INVALID_2FA_CODE' });
    expect(prisma.user.update).not.toHaveBeenCalled();
  });

  it('needs setup to have started', async () => {
    prisma.user.findUnique.mockResolvedValue(user({ totpSecret: null, totpEnabledAt: null }));
    await expect(enableTwoFactor({ id: 'usr_1' }, { code: '123456' })).rejects.toMatchObject({ code: 'TWO_FACTOR_NOT_STARTED' });
  });
});

describe('verifySecondFactor', () => {
  it('accepts a current authenticator code', async () => {
    expect(await verifySecondFactor(user(), totpCode(SECRET))).toBe(true);
    expect(prisma.user.update).not.toHaveBeenCalled();
  });

  it('accepts a recovery code once and removes it', async () => {
    expect(await verifySecondFactor(user(), ' AAAAA-BBBBB ')).toBe(true);
    expect(prisma.user.update).toHaveBeenCalledWith({
      where: { id: 'usr_1' },
      data: { totpRecoveryCodes: [sha256('ccccc-ddddd')] },
    });
  });

  it('rejects unknown codes', async () => {
    expect(await verifySecondFactor(user(), '99999-99999')).toBe(false);
    expect(await verifySecondFactor(user(), '')).toBe(false);
    expect(await verifySecondFactor(user({ totpSecret: null }), totpCode(SECRET))).toBe(false);
  });
});

describe('disableTwoFactor', () => {
  beforeEach(() => prisma.user.findUnique.mockResolvedValue(user()));

  it('needs the password and a valid code', async () => {
    const { token } = await disableTwoFactor({ id: 'usr_1' }, { password: 'Passw0rd!', code: totpCode(SECRET) });
    expect(prisma.user.update).toHaveBeenCalledWith({
      where: { id: 'usr_1' },
      data: { totpSecret: null, totpEnabledAt: null, totpRecoveryCodes: [] },
    });
    expect(verifyAccessToken(token).mfa).toBe(false);
  });

  it('rejects a wrong password', async () => {
    await expect(disableTwoFactor({ id: 'usr_1' }, { password: 'nope', code: totpCode(SECRET) })).rejects.toMatchObject({ status: 401 });
  });

  it('rejects a wrong code', async () => {
    await expect(disableTwoFactor({ id: 'usr_1' }, { password: 'Passw0rd!', code: '000000' })).rejects.toMatchObject({
      code: 'INVALID_2FA_CODE',
    });
  });
});

describe('login with two-factor', () => {
  beforeEach(() => prisma.user.findUnique.mockResolvedValue(user()));

  it('asks for the code after a correct password, without a session', async () => {
    expect(await login({ email: 'ada@example.com', password: 'Passw0rd!' })).toEqual({ mfaRequired: true });
  });

  it('opens a two-factor session with the right code', async () => {
    const { user: sessionUser, token } = await login({ email: 'ada@example.com', password: 'Passw0rd!', code: totpCode(SECRET) });
    expect(verifyAccessToken(token)).toMatchObject({ sub: 'usr_1', mfa: true });
    expect(sessionUser).not.toHaveProperty('totpSecret');
    expect(sessionUser).not.toHaveProperty('totpRecoveryCodes');
    expect(sessionUser).not.toHaveProperty('passwordHash');
  });

  it('rejects a wrong code', async () => {
    await expect(login({ email: 'ada@example.com', password: 'Passw0rd!', code: '000000' })).rejects.toMatchObject({
      code: 'INVALID_2FA_CODE',
    });
  });

  it('never reveals whether 2FA is on before the password is right', async () => {
    await expect(login({ email: 'ada@example.com', password: 'wrong' })).rejects.toMatchObject({ code: 'INVALID_CREDENTIALS' });
  });

  it('logs in without a code when 2FA is off', async () => {
    prisma.user.findUnique.mockResolvedValue(user({ totpEnabledAt: null, totpSecret: null }));
    const { token } = await login({ email: 'ada@example.com', password: 'Passw0rd!' });
    expect(verifyAccessToken(token).mfa).toBe(false);
  });
});
