/**
 * Completion rate as a percentage with one decimal, or null when the user has
 * no closed trades yet (so new traders are not shown as 0%).
 */
export function completionRate(completed, closed) {
  if (!closed) return null;
  return Math.round((completed / closed) * 1000) / 10;
}

/** Folds groupBy rows ({ userId, status, count }) into per-user trade stats. */
export function foldTradeStats(userIds, rows) {
  const totals = new Map(userIds.map((id) => [id, { completed: 0, closed: 0 }]));
  for (const { userId, status, count } of rows) {
    const entry = totals.get(userId);
    if (!entry) continue;
    entry.closed += count;
    if (status === 'COMPLETED') entry.completed += count;
  }
  return new Map(
    [...totals].map(([id, { completed, closed }]) => [
      id,
      { completedTrades: completed, completionRate: completionRate(completed, closed) },
    ]),
  );
}

/** Calculates average release time in seconds for each seller. */
export function averageReleaseSeconds(userIds, trades) {
  const totals = new Map(
    userIds.map((id) => [id, { seconds: 0, count: 0 }]),
  );

  for (const { sellerId, paidAt, completedAt } of trades) {
    const entry = totals.get(sellerId);
    if (!entry || paidAt == null || completedAt == null) continue;

    const seconds =
      (new Date(completedAt).getTime() - new Date(paidAt).getTime()) / 1000;

    if (!Number.isFinite(seconds) || seconds < 0) continue;

    entry.seconds += seconds;
    entry.count += 1;
  }

  return new Map(
    [...totals].map(([id, { seconds, count }]) => [
      id,
      count ? Math.round(seconds / count) : null,
    ]),
  );
}