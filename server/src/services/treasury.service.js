import { env } from '../config/env.js';
import { addXlm, compareXlm } from '../lib/amount.js';
import { logger } from '../lib/logger.js';
import { prisma } from '../lib/prisma.js';
import { explorerAccountUrl, horizon, isNotFound, platformKeypair } from '../stellar/client.js';

/** Trade states whose XLM should be sitting in an on-chain escrow account. */
export const ESCROWED_STATUSES = ['ESCROW_LOCKED', 'PAID', 'DISPUTED', 'RELEASING', 'REFUNDING'];

/** States where the escrow account is being closed, so it may already be gone. */
const SETTLING_STATUSES = ['RELEASING', 'REFUNDING'];

/** How many Horizon lookups run at once. */
const CONCURRENCY = 8;

/** Most escrows shown on the treasury page. */
const MAX_ESCROWS = 200;

/**
 * Reads an account's native XLM balance.
 * Returns { exists: true, balance } | { exists: false } | { error: true }.
 */
export async function readNativeBalance(publicKey) {
  try {
    const account = await horizon.loadAccount(publicKey);
    const native = account.balances.find((b) => b.asset_type === 'native');
    return { exists: true, balance: native?.balance ?? '0' };
  } catch (err) {
    if (isNotFound(err)) return { exists: false };
    logger.warn('Treasury balance lookup failed', { err, publicKey });
    return { error: true };
  }
}

/**
 * Compares an escrow's on-chain state with what the trade says it holds.
 *
 * OK        balance covers the trade amount
 * SHORT     balance is below the trade amount — investigate
 * MISSING   the account is gone while the trade still expects it — investigate
 * SETTLING  the account is gone because a release/refund is landing
 * UNKNOWN   Horizon couldn't be reached
 */
export function escrowHealth(trade, chain) {
  if (chain.error) return 'UNKNOWN';
  if (!chain.exists) return SETTLING_STATUSES.includes(trade.status) ? 'SETTLING' : 'MISSING';
  return compareXlm(chain.balance, trade.xlmAmount.toString()) < 0 ? 'SHORT' : 'OK';
}

/** Runs `fn` over `items` with at most `limit` in flight. */
async function mapLimited(items, limit, fn) {
  const results = new Array(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const i = next++;
      results[i] = await fn(items[i]);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return results;
}

async function platformSummary() {
  const publicKey = platformKeypair().publicKey();
  const chain = await readNativeBalance(publicKey);
  const minBalance = String(env.PLATFORM_MIN_BALANCE_XLM);
  const low = chain.error ? null : !chain.exists || compareXlm(chain.balance, minBalance) < 0;
  if (low) logger.warn('Platform account balance is low', { publicKey, balance: chain.balance ?? '0', minBalance });
  return {
    publicKey,
    explorerUrl: explorerAccountUrl(publicKey),
    exists: chain.exists ?? null,
    balance: chain.exists ? chain.balance : chain.error ? null : '0',
    minBalance,
    low,
    unreachable: Boolean(chain.error),
  };
}

/**
 * Everything an operator needs to see where the money is: the platform
 * account, every live escrow with its on-chain balance, and totals.
 */
export async function getTreasury() {
  const [platform, trades, pendingEscrow] = await Promise.all([
    platformSummary(),
    prisma.trade.findMany({
      where: { status: { in: ESCROWED_STATUSES }, escrowPublicKey: { not: null } },
      select: {
        id: true,
        status: true,
        xlmAmount: true,
        escrowPublicKey: true,
        paymentDeadline: true,
        createdAt: true,
        buyer: { select: { id: true, displayName: true } },
        seller: { select: { id: true, displayName: true } },
      },
      orderBy: { createdAt: 'asc' },
      take: MAX_ESCROWS,
    }),
    prisma.trade.count({ where: { status: 'PENDING_ESCROW' } }),
  ]);

  const escrows = await mapLimited(trades, CONCURRENCY, async (trade) => {
    const chain = await readNativeBalance(trade.escrowPublicKey);
    return {
      tradeId: trade.id,
      status: trade.status,
      buyer: trade.buyer,
      seller: trade.seller,
      expectedXlm: trade.xlmAmount.toString(),
      onChainXlm: chain.exists ? chain.balance : null,
      health: escrowHealth(trade, chain),
      escrowPublicKey: trade.escrowPublicKey,
      explorerUrl: explorerAccountUrl(trade.escrowPublicKey),
      paymentDeadline: trade.paymentDeadline,
      createdAt: trade.createdAt,
    };
  });

  const issues = escrows.filter((e) => e.health === 'SHORT' || e.health === 'MISSING');
  if (issues.length) {
    logger.error('Escrow balance mismatch', { trades: issues.map((e) => ({ id: e.tradeId, health: e.health })) });
  }

  return {
    network: env.STELLAR_NETWORK,
    platform,
    totals: {
      activeEscrows: escrows.length,
      pendingEscrow,
      expectedXlm: addXlm('0', ...escrows.map((e) => e.expectedXlm)),
      onChainXlm: addXlm('0', ...escrows.filter((e) => e.onChainXlm).map((e) => e.onChainXlm)),
      issues: issues.length,
      truncated: trades.length === MAX_ESCROWS,
    },
    escrows,
    checkedAt: new Date().toISOString(),
  };
}
