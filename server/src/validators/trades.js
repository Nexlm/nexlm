import { z } from 'zod';
import { id, pageQuery, paymentMethod } from './common.js';

export const openTradeBody = z.object({
  orderId: id,
  paymentMethod,
});

export const myTradesQuery = z.object({
  scope: z.enum(['active', 'completed', 'cancelled', 'all']).default('all'),
  ...pageQuery,
});

export const sendMessageBody = z.object({
  content: z
    .string()
    .trim()
    .max(2000, 'Message must be 2000 characters or fewer')
    .optional()
    .transform((v) => v || undefined),
});

export const disputeBody = z.object({
  reason: z
    .string()
    .trim()
    .min(10, 'Tell the admin what went wrong (at least 10 characters)')
    .max(500, 'Keep it under 500 characters — add details in the chat'),
});
