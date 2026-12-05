import { prisma } from '../lib/prisma.js';
import { averageReleaseSeconds, foldTradeStats } from '../lib/reputation.js';

const CLOSED_STATUSES = ['COMPLETED', 'CANCELLED'];

/** Completed trade count, completion rate and average release time. */
export async function getTradeStats(userIds) {
  const ids = [...new Set(userIds)];
  if (ids.length === 0) return new Map();

  const [asBuyer, asSeller, completedSales] = await Promise.all([
    prisma.trade.groupBy({
      by: ['buyerId', 'status'],
      where: { buyerId: { in: ids }, status: { in: CLOSED_STATUSES } },
      _count: { _all: true },
    }),
    prisma.trade.groupBy({
      by: ['sellerId', 'status'],
      where: { sellerId: { in: ids }, status: { in: CLOSED_STATUSES } },
      _count: { _all: true },
    }),
    prisma.trade.findMany({
      where: {
        sellerId: { in: ids },
        status: 'COMPLETED',
        paidAt: { not: null },
        completedAt: { not: null },
      },
      select: {
        sellerId: true,
        paidAt: true,
        completedAt: true,
      },
    }),
  ]);

  const rows = [
    ...asBuyer.map((r) => ({ userId: r.buyerId, status: r.status, count: r._count._all })),
    ...asSeller.map((r) => ({ userId: r.sellerId, status: r.status, count: r._count._all })),
  ];

  const stats = foldTradeStats(ids, rows);
  const releaseTimes = averageReleaseSeconds(ids, completedSales);

  for (const [id, entry] of stats) {
    entry.avgReleaseSeconds = releaseTimes.get(id);
  }

  return stats;
}

export async function getUserTradeStats(userId) {
  const stats = await getTradeStats([userId]);
  return stats.get(userId);
}

/** Adds `stats` to each object's nested user (defaults to the `user` key). */
export async function withUserStats(items, key = 'user') {
  const stats = await getTradeStats(items.map((i) => i[key].id));
  return items.map((i) => ({ ...i, [key]: { ...i[key], stats: stats.get(i[key].id) } }));
}
