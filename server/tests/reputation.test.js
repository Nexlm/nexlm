import { describe, expect, it } from 'vitest';
import {
  averageReleaseSeconds,
  completionRate,
  foldTradeStats,
} from '../src/lib/reputation.js';

describe('completionRate', () => {
  it('is null for traders with no closed trades', () => {
    expect(completionRate(0, 0)).toBeNull();
  });

  it('rounds to one decimal place', () => {
    expect(completionRate(2, 3)).toBe(66.7);
    expect(completionRate(10, 10)).toBe(100);
  });
});

describe('foldTradeStats', () => {
  it('merges buyer and seller rows per user', () => {
    const stats = foldTradeStats(
      ['u1', 'u2', 'u3'],
      [
        { userId: 'u1', status: 'COMPLETED', count: 8 },
        { userId: 'u1', status: 'CANCELLED', count: 1 },
        { userId: 'u1', status: 'COMPLETED', count: 1 },
        { userId: 'u2', status: 'CANCELLED', count: 2 },
        { userId: 'unknown', status: 'COMPLETED', count: 5 },
      ],
    );
    expect(stats.get('u1')).toEqual({ completedTrades: 9, completionRate: 90 });
    expect(stats.get('u2')).toEqual({ completedTrades: 0, completionRate: 0 });
    expect(stats.get('u3')).toEqual({ completedTrades: 0, completionRate: null });
    expect(stats.has('unknown')).toBe(false);
  });
});

describe('averageReleaseSeconds', () => {
  const paidAt = new Date('2026-01-01T10:00:00Z');

  const trade = (sellerId, seconds) => ({
    sellerId,
    paidAt,
    completedAt: new Date(paidAt.getTime() + seconds * 1000),
  });

  it('calculates average release time per seller', () => {
    const stats = averageReleaseSeconds(
      ['u1', 'u2'],
      [
        trade('u1', 120),
        trade('u1', 240),
        trade('u1', 360),
        trade('u2', 60),
      ],
    );

    expect(stats.get('u1')).toBe(240);
    expect(stats.get('u2')).toBe(60);
  });

  it('returns null when a seller has no trades', () => {
    const stats = averageReleaseSeconds(['u1'], []);
    expect(stats.get('u1')).toBeNull();
  });

  it('ignores trades with missing or invalid timestamps', () => {
    const stats = averageReleaseSeconds(
      ['u1'],
      [
        trade('u1', 120),
        { sellerId: 'u1', paidAt: null, completedAt: paidAt },
        { sellerId: 'u1', paidAt, completedAt: null },
        { sellerId: 'u1', paidAt, completedAt: 'invalid' },
        trade('u1', -60),
      ],
    );

    expect(stats.get('u1')).toBe(120);
  });

  it('ignores sellers that were not requested', () => {
    const stats = averageReleaseSeconds(
      ['u1'],
      [trade('unknown', 120)],
    );

    expect(stats.get('u1')).toBeNull();
    expect(stats.has('unknown')).toBe(false);
  });

  it('preserves a valid zero-second release time', () => {
    const stats = averageReleaseSeconds(
      ['u1'],
      [trade('u1', 0)],
    );

    expect(stats.get('u1')).toBe(0);
  });

  it('rounds the average to the nearest second', () => {
    const stats = averageReleaseSeconds(
      ['u1'],
      [trade('u1', 60), trade('u1', 61)],
    );

    expect(stats.get('u1')).toBe(61);
  });
});
