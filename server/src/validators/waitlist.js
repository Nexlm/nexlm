import { z } from 'zod';
import { email, pageQuery } from './common.js';

export const joinWaitlistBody = z.object({
  email,
  role: z
    .string()
    .trim()
    .toUpperCase()
    .pipe(z.enum(['BUYER', 'SELLER', 'TRADER'], { message: 'Choose buyer, seller or trader' })),
});

export const listWaitlistQuery = z.object({ ...pageQuery });
