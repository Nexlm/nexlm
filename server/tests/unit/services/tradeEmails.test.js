import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../../src/lib/prisma.js', () => ({ prisma: { user: { findMany: vi.fn() } } }));
vi.mock('../../../src/services/email.service.js', () => ({ sendTradeUpdateEmail: vi.fn() }));

const { prisma } = await import('../../../src/lib/prisma.js');
const { sendTradeUpdateEmail } = await import('../../../src/services/email.service.js');
const { emailTradeUpdate, tradeEmailsFor } = await import('../../../src/services/tradeEmails.service.js');

const trade = (status, extra = {}) => ({
  id: 'trade_1',
  status,
  buyerId: 'buyer',
  sellerId: 'seller',
  xlmAmount: '250',
  ngnAmount: '125000.00',
  ...extra,
});

beforeEach(() => {
  vi.clearAllMocks();
  prisma.user.findMany.mockResolvedValue([
    { id: 'buyer', email: 'buyer@example.com' },
    { id: 'seller', email: 'seller@example.com' },
  ]);
  sendTradeUpdateEmail.mockResolvedValue();
});

describe('tradeEmailsFor', () => {
  it('tells the buyer to pay and the seller to wait when escrow locks', () => {
    const { buyer, seller } = tradeEmailsFor(trade('ESCROW_LOCKED'));
    expect(buyer.subject).toMatch(/Pay ₦125,000\.00 within 15 minutes/);
    expect(seller.subject).toMatch(/250 XLM locked/);
    expect(seller.paragraphs.join(' ')).toMatch(/Never release because of a screenshot/);
  });

  it('only asks the seller to act once the buyer marks paid', () => {
    const { buyer, seller } = tradeEmailsFor(trade('PAID'));
    expect(buyer).toBeNull();
    expect(seller.subject).toMatch(/check, then release/);
  });

  it('confirms completion to both sides', () => {
    const { buyer, seller } = tradeEmailsFor(trade('COMPLETED'));
    expect(buyer.subject).toBe('250 XLM is in your wallet');
    expect(seller.subject).toMatch(/released/);
  });

  it('explains why a trade was cancelled', () => {
    const { buyer, seller } = tradeEmailsFor(trade('CANCELLED', { cancelReason: 'PAYMENT_TIMEOUT' }));
    expect(buyer.paragraphs[0]).toMatch(/payment window ran out/);
    expect(seller.subject).toMatch(/back in your wallet/);
  });

  it('sends nothing for transitional states', () => {
    for (const status of ['PENDING_ESCROW', 'RELEASING', 'REFUNDING']) {
      expect(tradeEmailsFor(trade(status))).toEqual({ buyer: null, seller: null });
    }
  });
});

describe('emailTradeUpdate', () => {
  it('emails each party at their own address with a link to the trade', async () => {
    await emailTradeUpdate(trade('ESCROW_LOCKED'));

    expect(sendTradeUpdateEmail).toHaveBeenCalledTimes(2);
    const [toBuyer, toSeller] = sendTradeUpdateEmail.mock.calls;
    expect(toBuyer[0]).toBe('buyer@example.com');
    expect(toSeller[0]).toBe('seller@example.com');
    expect(toBuyer[1]).toMatchObject({ tradeId: 'trade_1' });
  });

  it('only emails the seller when the buyer marks paid', async () => {
    await emailTradeUpdate(trade('PAID'));
    expect(sendTradeUpdateEmail).toHaveBeenCalledTimes(1);
    expect(sendTradeUpdateEmail.mock.calls[0][0]).toBe('seller@example.com');
  });

  it('does not look anyone up when there is nothing to send', async () => {
    await emailTradeUpdate(trade('RELEASING'));
    expect(prisma.user.findMany).not.toHaveBeenCalled();
  });

  it('never throws when sending fails', async () => {
    sendTradeUpdateEmail.mockRejectedValue(new Error('smtp down'));
    await expect(emailTradeUpdate(trade('COMPLETED'))).resolves.toBeUndefined();
  });

  it('never throws when the lookup fails', async () => {
    prisma.user.findMany.mockRejectedValue(new Error('db down'));
    await expect(emailTradeUpdate(trade('COMPLETED'))).resolves.toBeUndefined();
  });
});
