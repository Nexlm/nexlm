import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../../src/lib/prisma.js', () => {
  const prisma = {
    trade: { findUnique: vi.fn(), updateMany: vi.fn(), update: vi.fn() },
    order: { updateMany: vi.fn(async () => ({ count: 0 })) },
    message: { create: vi.fn(async ({ data }) => data) },
    transaction: { create: vi.fn() },
    user: { findMany: vi.fn(async () => []) },
    $transaction: vi.fn(async (arg) => (Array.isArray(arg) ? Promise.all(arg) : arg(prisma))),
  };
  return { prisma };
});
vi.mock('../../../src/socket/io.js', () => ({ broadcast: vi.fn(), emitToTrade: vi.fn(), emitToUser: vi.fn() }));
vi.mock('../../../src/stellar/escrow.js', () => ({
  createEscrowKeypair: vi.fn(),
  lockEscrow: vi.fn(),
  releaseEscrow: vi.fn(),
  refundEscrow: vi.fn(),
  findEscrowTransactions: vi.fn(),
  ESCROW_MEMOS: { lock: 'lock', release: 'release', refund: 'refund' },
}));
vi.mock('../../../src/stellar/wallet.js', () => ({ getXlmBalance: vi.fn() }));
vi.mock('../../../src/lib/secrets.js', () => ({ decryptSecret: vi.fn() }));
vi.mock('../../../src/services/tradeEmails.service.js', () => ({
  emailTradeUpdate: vi.fn(),
  emailAdminsAboutDispute: vi.fn(),
}));

const { prisma } = await import('../../../src/lib/prisma.js');
const { releaseEscrow, refundEscrow } = await import('../../../src/stellar/escrow.js');
const emails = await import('../../../src/services/tradeEmails.service.js');
const { disputeTrade, releaseTrade, resolveDispute } = await import('../../../src/services/trade.service.js');

const trade = (overrides = {}) => ({
  id: 'trd_1',
  orderId: 'ord_1',
  buyerId: 'buyer',
  sellerId: 'seller',
  status: 'PAID',
  xlmAmount: '250',
  escrowPublicKey: 'GESCROW',
  paymentDeadline: new Date(Date.now() - 60_000),
  paidAt: new Date(),
  buyer: { stellarPublicKey: 'GBUYER' },
  seller: { stellarPublicKey: 'GSELLER' },
  ...overrides,
});

const systemMessages = () => prisma.message.create.mock.calls.map(([{ data }]) => data.content);

beforeEach(() => {
  vi.clearAllMocks();
  prisma.trade.findUnique.mockResolvedValue(trade());
  prisma.trade.updateMany.mockResolvedValue({ count: 1 });
  prisma.trade.update.mockImplementation(async ({ data }) => ({ ...trade(), ...data }));
  releaseEscrow.mockResolvedValue({ txHash: 'release-hash' });
  refundEscrow.mockResolvedValue({ txHash: 'refund-hash' });
});

describe('disputeTrade', () => {
  it('moves a paid trade into dispute and records who raised it and why', async () => {
    await disputeTrade({ id: 'buyer' }, 'trd_1', { reason: 'I paid but the seller is not releasing' });

    expect(prisma.trade.updateMany).toHaveBeenCalledWith({
      where: { id: 'trd_1', status: 'PAID' },
      data: expect.objectContaining({
        status: 'DISPUTED',
        disputedById: 'buyer',
        disputeReason: 'I paid but the seller is not releasing',
        disputedAt: expect.any(Date),
      }),
    });
    expect(systemMessages()[0]).toMatch(/The buyer opened a dispute.*XLM stays locked/);
  });

  it('emails the parties and the admins', async () => {
    await disputeTrade({ id: 'seller' }, 'trd_1', { reason: 'No money arrived in my account' });
    expect(emails.emailTradeUpdate).toHaveBeenCalled();
    expect(emails.emailAdminsAboutDispute).toHaveBeenCalled();
  });

  it('does not touch the escrow', async () => {
    await disputeTrade({ id: 'buyer' }, 'trd_1', { reason: 'Seller went quiet after payment' });
    expect(releaseEscrow).not.toHaveBeenCalled();
    expect(refundEscrow).not.toHaveBeenCalled();
  });

  it('is only possible after payment is marked', async () => {
    prisma.trade.findUnique.mockResolvedValue(trade({ status: 'ESCROW_LOCKED' }));
    await expect(disputeTrade({ id: 'buyer' }, 'trd_1', { reason: 'too early to dispute' })).rejects.toMatchObject({ status: 409 });
  });

  it('keeps outsiders out', async () => {
    await expect(disputeTrade({ id: 'stranger' }, 'trd_1', { reason: 'not my trade at all' })).rejects.toMatchObject({ status: 403 });
  });

  it('fails cleanly if the trade changed in the meantime', async () => {
    prisma.trade.updateMany.mockResolvedValue({ count: 0 });
    await expect(disputeTrade({ id: 'buyer' }, 'trd_1', { reason: 'race with the seller' })).rejects.toMatchObject({ status: 409 });
  });
});

describe('seller release during a dispute', () => {
  it('is still allowed', async () => {
    prisma.trade.findUnique.mockResolvedValue(trade({ status: 'DISPUTED', disputedAt: new Date() }));
    await expect(releaseTrade({ id: 'seller' }, 'trd_1')).resolves.toMatchObject({ status: 'COMPLETED' });
  });
});

describe('resolveDispute', () => {
  const admin = { id: 'adm_1', role: 'ADMIN' };
  const disputed = trade({ status: 'DISPUTED', disputedAt: new Date() });

  beforeEach(() => prisma.trade.findUnique.mockResolvedValue(disputed));

  it('releases to the buyer and records the decision', async () => {
    await resolveDispute(admin, 'trd_1', { outcome: 'RELEASE', note: 'Bank statement shows the payment' });

    expect(prisma.trade.update).toHaveBeenCalledWith({
      where: { id: 'trd_1' },
      data: { resolution: 'RELEASED_TO_BUYER', resolutionNote: 'Bank statement shows the payment', resolvedById: 'adm_1' },
    });
    expect(releaseEscrow).toHaveBeenCalled();
    expect(prisma.trade.updateMany).toHaveBeenCalledWith({
      where: { id: 'trd_1', status: { in: ['DISPUTED'] } },
      data: { status: 'RELEASING' },
    });
    expect(systemMessages().at(-1)).toMatch(/in the buyer's favour. Reason: Bank statement shows the payment/);
  });

  it('refunds the seller without putting the order back on the market', async () => {
    await resolveDispute(admin, 'trd_1', { outcome: 'REFUND', note: 'Buyer never sent the Naira' });

    expect(refundEscrow).toHaveBeenCalled();
    expect(releaseEscrow).not.toHaveBeenCalled();
    expect(prisma.order.updateMany).not.toHaveBeenCalled();
    expect(prisma.trade.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ status: 'CANCELLED', cancelReason: 'DISPUTE_REFUNDED' }) }),
    );
    expect(systemMessages().at(-1)).toMatch(/in the seller's favour/);
  });

  it('marks the dispute resolved only after the money moved', async () => {
    releaseEscrow.mockRejectedValue(Object.assign(new Error('tx_failed'), { code: 'STELLAR_TX_FAILED' }));
    await expect(resolveDispute(admin, 'trd_1', { outcome: 'RELEASE', note: 'Payment confirmed by bank' })).rejects.toThrow();

    const resolvedAtWrites = prisma.trade.update.mock.calls.filter(([{ data }]) => data.resolvedAt);
    expect(resolvedAtWrites).toHaveLength(0);
    expect(prisma.trade.update).toHaveBeenCalledWith({ where: { id: 'trd_1' }, data: { status: 'DISPUTED' } });
  });

  it('only resolves disputed trades', async () => {
    prisma.trade.findUnique.mockResolvedValue(trade({ status: 'PAID' }));
    await expect(resolveDispute(admin, 'trd_1', { outcome: 'REFUND', note: 'Not actually disputed' })).rejects.toMatchObject({ status: 409 });
    expect(refundEscrow).not.toHaveBeenCalled();
  });
});
