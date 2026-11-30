import { env } from '../config/env.js';
import { logger } from '../lib/logger.js';
import { prisma } from '../lib/prisma.js';
import { sendTradeUpdateEmail } from './email.service.js';

/** Give up on a slow mail server rather than hold up the trade request. */
const SEND_TIMEOUT_MS = 8_000;

const ngn = (value) => `₦${Number(value).toLocaleString('en-NG', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const xlm = (value) => `${Number(value).toLocaleString('en-NG', { maximumFractionDigits: 7 })} XLM`;

const CANCEL_REASONS = {
  PAYMENT_TIMEOUT: 'The payment window ran out before the buyer marked the order as paid.',
  BUYER_CANCELLED: 'The buyer cancelled the trade.',
  SELLER_CANCELLED: 'The seller cancelled the trade.',
  DISPUTE_REFUNDED: 'A Nexlm admin reviewed the dispute and returned the XLM to the seller.',
};

/**
 * Builds the emails for a trade's new status. Returns { buyer, seller }, each
 * an email or null. Only states where someone needs to know (or act) send mail.
 */
export function tradeEmailsFor(trade) {
  const amount = xlm(trade.xlmAmount);
  const naira = ngn(trade.ngnAmount);
  const ref = `Trade ${trade.id}`;

  switch (trade.status) {
    case 'ESCROW_LOCKED':
      return {
        buyer: {
          subject: `Pay ${naira} within ${env.TRADE_PAYMENT_WINDOW_MINUTES} minutes — ${amount} is locked for you`,
          heading: 'Your XLM is locked in escrow',
          paragraphs: [
            `${amount} is now locked in escrow for you. Send ${naira} to the seller using the payment details in the trade room, then tap "I've paid".`,
            `You have ${env.TRADE_PAYMENT_WINDOW_MINUTES} minutes. If you don't mark the order as paid in time, the trade is cancelled and the XLM goes back to the seller.`,
            ref,
          ],
        },
        seller: {
          subject: `New trade: ${amount} locked in escrow`,
          heading: 'A buyer opened a trade on your ad',
          paragraphs: [
            `${amount} from your wallet is locked in escrow. The buyer has ${env.TRADE_PAYMENT_WINDOW_MINUTES} minutes to send you ${naira}.`,
            'Wait until the money is actually in your account before you release. Never release because of a screenshot alone.',
            ref,
          ],
        },
      };

    case 'PAID':
      return {
        buyer: null,
        seller: {
          subject: `Buyer says they've paid ${naira} — check, then release`,
          heading: 'The buyer marked the order as paid',
          paragraphs: [
            `Check your bank or wallet app for ${naira}. Once it has arrived in full, release ${amount} from the trade room.`,
            "If the money hasn't arrived, don't release. Message the buyer in the trade chat.",
            ref,
          ],
        },
      };

    case 'DISPUTED': {
      const opener = trade.disputedById === trade.buyerId ? 'The buyer' : 'The seller';
      const body = [
        `${opener} opened a dispute: "${trade.disputeReason}"`,
        `The ${amount} stays locked in escrow while a Nexlm admin reviews the trade chat and payment proof. Post any evidence (receipts, bank screenshots) in the trade chat.`,
        ref,
      ];
      return {
        buyer: { subject: 'A dispute was opened on your trade', heading: 'Dispute opened', paragraphs: body },
        seller: { subject: 'A dispute was opened on your trade', heading: 'Dispute opened', paragraphs: body },
      };
    }

    case 'COMPLETED':
      return {
        buyer: {
          subject: `${amount} is in your wallet`,
          heading: 'Trade complete',
          paragraphs: [`The seller released ${amount} to your Nexlm wallet.`, ref],
        },
        seller: {
          subject: `Trade complete — ${amount} released`,
          heading: 'Trade complete',
          paragraphs: [`You released ${amount} for ${naira}.`, ref],
        },
      };

    case 'CANCELLED': {
      const why = CANCEL_REASONS[trade.cancelReason] ?? 'The trade was cancelled.';
      return {
        buyer: {
          subject: 'Your trade was cancelled',
          heading: 'Trade cancelled',
          paragraphs: [why, "If you already sent money, contact the seller in the trade chat right away.", ref],
        },
        seller: {
          subject: `Trade cancelled — ${amount} is back in your wallet`,
          heading: 'Trade cancelled',
          paragraphs: [why, `The ${amount} held in escrow has been returned to your wallet.`, ref],
        },
      };
    }

    default:
      return { buyer: null, seller: null };
  }
}

function withTimeout(promise) {
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error('Email send timed out')), SEND_TIMEOUT_MS);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

/** Tells every admin a dispute needs review. Never throws. */
export async function emailAdminsAboutDispute(trade) {
  try {
    const admins = await prisma.user.findMany({ where: { role: 'ADMIN', status: 'ACTIVE' }, select: { email: true } });
    const email = {
      subject: `Dispute to review: ${xlm(trade.xlmAmount)} for ${ngn(trade.ngnAmount)}`,
      heading: 'A trade needs your review',
      paragraphs: [
        `${trade.disputedById === trade.buyerId ? 'The buyer' : 'The seller'} disputed trade ${trade.id}: "${trade.disputeReason}"`,
        'Review the chat and payment proof, then release to the buyer or refund the seller from the admin trade page.',
      ],
      tradeId: trade.id,
      path: `/admin/trades/${trade.id}`,
    };
    const results = await Promise.allSettled(admins.map((a) => withTimeout(sendTradeUpdateEmail(a.email, email))));
    for (const r of results) {
      if (r.status === 'rejected') logger.warn('Dispute admin email failed', { err: r.reason, tradeId: trade.id });
    }
  } catch (err) {
    logger.warn('Dispute admin emails skipped', { err, tradeId: trade?.id });
  }
}

/**
 * Emails both parties about a trade's new status. Never throws: a mail problem
 * is logged and must not undo or block a trade that has already moved.
 */
export async function emailTradeUpdate(trade) {
  try {
    const emails = tradeEmailsFor(trade);
    if (!emails.buyer && !emails.seller) return;

    const users = await prisma.user.findMany({
      where: { id: { in: [trade.buyerId, trade.sellerId] } },
      select: { id: true, email: true },
    });
    const emailOf = (id) => users.find((u) => u.id === id)?.email;

    const sends = [
      [emailOf(trade.buyerId), emails.buyer],
      [emailOf(trade.sellerId), emails.seller],
    ]
      .filter(([to, email]) => to && email)
      .map(([to, email]) => withTimeout(sendTradeUpdateEmail(to, { ...email, tradeId: trade.id })));

    const results = await Promise.allSettled(sends);
    for (const r of results) {
      if (r.status === 'rejected') logger.warn('Trade email failed', { err: r.reason, tradeId: trade.id });
    }
  } catch (err) {
    logger.warn('Trade emails skipped', { err, tradeId: trade?.id });
  }
}
