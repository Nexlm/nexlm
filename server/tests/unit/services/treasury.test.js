import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../../src/lib/prisma.js', () => ({
  prisma: { trade: { findMany: vi.fn(), count: vi.fn() } },
}));
vi.mock('../../../src/stellar/client.js', () => ({
  horizon: { loadAccount: vi.fn() },
  isNotFound: (err) => err?.response?.status === 404,
  platformKeypair: () => ({ publicKey: () => 'GPLATFORM' }),
  explorerAccountUrl: (key) => `https://stellar.expert/explorer/testnet/account/${key}`,
}));

const { prisma } = await import('../../../src/lib/prisma.js');
const { horizon } = await import('../../../src/stellar/client.js');
const { escrowHealth, getTreasury, readNativeBalance } = await import('../../../src/services/treasury.service.js');

const notFound = Object.assign(new Error('Not Found'), { response: { status: 404 } });
const account = (balance) => ({ balances: [{ asset_type: 'native', balance }] });

const trade = (id, status, xlmAmount, escrowPublicKey = `GESCROW${id}`) => ({
  id,
  status,
  xlmAmount: { toString: () => xlmAmount },
  escrowPublicKey,
  paymentDeadline: new Date('2026-12-01T10:15:00Z'),
  createdAt: new Date('2026-12-01T10:00:00Z'),
  buyer: { id: 'b', displayName: 'Buyer' },
  seller: { id: 's', displayName: 'Seller' },
});

beforeEach(() => {
  vi.clearAllMocks();
  prisma.trade.findMany.mockResolvedValue([]);
  prisma.trade.count.mockResolvedValue(0);
  horizon.loadAccount.mockResolvedValue(account('50.0000000'));
});

describe('readNativeBalance', () => {
  it('returns the native XLM balance', async () => {
    expect(await readNativeBalance('GX')).toEqual({ exists: true, balance: '50.0000000' });
  });

  it('reports a missing account', async () => {
    horizon.loadAccount.mockRejectedValue(notFound);
    expect(await readNativeBalance('GX')).toEqual({ exists: false });
  });

  it('reports Horizon failures without throwing', async () => {
    horizon.loadAccount.mockRejectedValue(new Error('timeout'));
    expect(await readNativeBalance('GX')).toEqual({ error: true });
  });
});

describe('escrowHealth', () => {
  const t = (status, amount = '100') => ({ status, xlmAmount: { toString: () => amount } });

  it('is OK when the balance covers the trade', () => {
    expect(escrowHealth(t('ESCROW_LOCKED'), { exists: true, balance: '101.9999' })).toBe('OK');
    expect(escrowHealth(t('PAID'), { exists: true, balance: '100' })).toBe('OK');
  });

  it('is SHORT when the balance is below the trade amount', () => {
    expect(escrowHealth(t('PAID'), { exists: true, balance: '99.9999999' })).toBe('SHORT');
  });

  it('is MISSING when a locked escrow account is gone', () => {
    expect(escrowHealth(t('ESCROW_LOCKED'), { exists: false })).toBe('MISSING');
  });

  it('is SETTLING when the account closed during release or refund', () => {
    expect(escrowHealth(t('RELEASING'), { exists: false })).toBe('SETTLING');
    expect(escrowHealth(t('REFUNDING'), { exists: false })).toBe('SETTLING');
  });

  it('is UNKNOWN when Horizon could not be reached', () => {
    expect(escrowHealth(t('PAID'), { error: true })).toBe('UNKNOWN');
  });
});

describe('getTreasury', () => {
  it('summarises the platform account and every live escrow', async () => {
    prisma.trade.findMany.mockResolvedValue([trade('1', 'ESCROW_LOCKED', '100'), trade('2', 'PAID', '25.5')]);
    prisma.trade.count.mockResolvedValue(3);
    horizon.loadAccount.mockImplementation(async (key) =>
      account({ GPLATFORM: '12.5', GESCROW1: '101.99', GESCROW2: '27.49' }[key]),
    );

    const result = await getTreasury();

    expect(result.platform).toMatchObject({ publicKey: 'GPLATFORM', exists: true, balance: '12.5', minBalance: '5', low: false });
    expect(result.platform.explorerUrl).toContain('/account/GPLATFORM');
    expect(result.totals).toEqual({
      activeEscrows: 2,
      pendingEscrow: 3,
      expectedXlm: '125.5',
      onChainXlm: '129.48',
      issues: 0,
      truncated: false,
    });
    expect(result.escrows[0]).toMatchObject({ tradeId: '1', expectedXlm: '100', onChainXlm: '101.99', health: 'OK' });
    expect(result.escrows[0].explorerUrl).toContain('/account/GESCROW1');
  });

  it('only looks at trades whose XLM should be in escrow', async () => {
    await getTreasury();
    const { where } = prisma.trade.findMany.mock.calls[0][0];
    expect(where.status.in).toEqual(['ESCROW_LOCKED', 'PAID', 'DISPUTED', 'RELEASING', 'REFUNDING']);
    expect(where.escrowPublicKey).toEqual({ not: null });
  });

  it('flags an unfunded platform account as low', async () => {
    horizon.loadAccount.mockRejectedValue(notFound);
    const { platform } = await getTreasury();
    expect(platform).toMatchObject({ exists: false, balance: '0', low: true, unreachable: false });
  });

  it('flags a platform balance under the minimum', async () => {
    horizon.loadAccount.mockResolvedValue(account('4.9999999'));
    expect((await getTreasury()).platform.low).toBe(true);
  });

  it('counts mismatched escrows as issues', async () => {
    prisma.trade.findMany.mockResolvedValue([trade('1', 'PAID', '100'), trade('2', 'ESCROW_LOCKED', '10')]);
    horizon.loadAccount.mockImplementation(async (key) => {
      if (key === 'GESCROW2') throw notFound;
      return account(key === 'GESCROW1' ? '50' : '20');
    });

    const { totals, escrows } = await getTreasury();

    expect(escrows.map((e) => e.health)).toEqual(['SHORT', 'MISSING']);
    expect(totals.issues).toBe(2);
    expect(totals.onChainXlm).toBe('50');
  });

  it('still answers when Horizon is down', async () => {
    prisma.trade.findMany.mockResolvedValue([trade('1', 'PAID', '100')]);
    horizon.loadAccount.mockRejectedValue(new Error('down'));

    const { platform, escrows, totals } = await getTreasury();

    expect(platform).toMatchObject({ balance: null, low: null, unreachable: true });
    expect(escrows[0].health).toBe('UNKNOWN');
    expect(totals.issues).toBe(0);
  });
});
