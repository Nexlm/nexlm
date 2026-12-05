import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../../src/lib/prisma.js', () => ({
  prisma: {
    trade: {
      groupBy: vi.fn(),
      findMany: vi.fn(),
    },
  },
}));

const { prisma } = await import('../../../src/lib/prisma.js');
const { getTradeStats, getUserTradeStats, withUserStats } = await import(
  '../../../src/services/reputation.service.js'
);

beforeEach(() => {
  vi.clearAllMocks();
  prisma.trade.findMany.mockResolvedValue([]);
});

const mockGroups = (buyerRows, sellerRows) => {
  prisma.trade.groupBy.mockResolvedValueOnce(buyerRows).mockResolvedValueOnce(sellerRows);
};

describe('getTradeStats', () => {
  it('skips the query when there are no users', async () => {
    expect((await getTradeStats([])).size).toBe(0);
    expect(prisma.trade.groupBy).not.toHaveBeenCalled();
    expect(prisma.trade.findMany).not.toHaveBeenCalled();
  });

  it('combines buy-side and sell-side history', async () => {
    mockGroups(
      [{ buyerId: 'ada', status: 'COMPLETED', _count: { _all: 3 } }],
      [
        { sellerId: 'ada', status: 'COMPLETED', _count: { _all: 1 } },
        { sellerId: 'ada', status: 'CANCELLED', _count: { _all: 1 } },
      ],
    );

    expect((await getTradeStats(['ada'])).get('ada')).toEqual({
      completedTrades: 4,
      completionRate: 80,
      avgReleaseSeconds: null,
    });
  });

  it('deduplicates user ids', async () => {
    mockGroups([], []);
    await getTradeStats(['ada', 'ada']);

    expect(prisma.trade.groupBy.mock.calls[0][0].where.buyerId.in).toEqual(['ada']);
    expect(prisma.trade.findMany.mock.calls[0][0].where.sellerId.in).toEqual(['ada']);
  });

  it('only counts closed trades', async () => {
    mockGroups([], []);
    await getTradeStats(['ada']);

    expect(prisma.trade.groupBy.mock.calls[0][0].where.status).toEqual({
      in: ['COMPLETED', 'CANCELLED'],
    });
  });

  it('queries only completed seller trades with timestamps', async () => {
    mockGroups([], []);
    await getTradeStats(['ada']);

    expect(prisma.trade.findMany).toHaveBeenCalledWith({
      where: {
        sellerId: { in: ['ada'] },
        status: 'COMPLETED',
        paidAt: { not: null },
        completedAt: { not: null },
      },
      select: {
        sellerId: true,
        paidAt: true,
        completedAt: true,
      },
    });
  });

  it('includes average release time in each seller stats', async () => {
    mockGroups(
      [],
      [{ sellerId: 'ada', status: 'COMPLETED', _count: { _all: 2 } }],
    );

    prisma.trade.findMany.mockResolvedValue([
      {
        sellerId: 'ada',
        paidAt: new Date('2026-01-01T10:00:00Z'),
        completedAt: new Date('2026-01-01T10:02:00Z'),
      },
      {
        sellerId: 'ada',
        paidAt: new Date('2026-01-01T11:00:00Z'),
        completedAt: new Date('2026-01-01T11:06:00Z'),
      },
    ]);

    const stats = await getTradeStats(['ada', 'tunde']);

    expect(stats.get('ada')).toEqual({
      completedTrades: 2,
      completionRate: 100,
      avgReleaseSeconds: 240,
    });

    expect(stats.get('tunde')).toEqual({
      completedTrades: 0,
      completionRate: null,
      avgReleaseSeconds: null,
    });
  });
});

describe('getUserTradeStats', () => {
  it('returns one user’s stats', async () => {
    mockGroups(
      [{ buyerId: 'ada', status: 'COMPLETED', _count: { _all: 2 } }],
      [],
    );

    expect(await getUserTradeStats('ada')).toEqual({
      completedTrades: 2,
      completionRate: 100,
      avgReleaseSeconds: null,
    });
  });
});

describe('withUserStats', () => {
  it('attaches stats to the nested user of each item', async () => {
    mockGroups(
      [{ buyerId: 'u1', status: 'COMPLETED', _count: { _all: 5 } }],
      [],
    );

    const [order] = await withUserStats([
      { id: 'o1', user: { id: 'u1', displayName: 'ada' } },
    ]);

    expect(order).toEqual({
      id: 'o1',
      user: {
        id: 'u1',
        displayName: 'ada',
        stats: {
          completedTrades: 5,
          completionRate: 100,
          avgReleaseSeconds: null,
        },
      },
    });
  });
});
