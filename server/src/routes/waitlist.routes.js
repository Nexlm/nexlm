import cors from 'cors';
import { Router } from 'express';
import { asyncHandler } from '../lib/asyncHandler.js';
import { waitlistLimiter } from '../middleware/rateLimit.js';
import { validate } from '../middleware/validate.js';
import { joinWaitlist } from '../services/waitlist.service.js';
import { joinWaitlistBody } from '../validators/waitlist.js';

/**
 * Public early-access sign-up used by the marketing site. It is mounted before
 * the app's credentialed CORS policy so any origin may post to it; it accepts
 * no cookies or tokens and returns nothing sensitive.
 */
const router = Router();

router.use(cors({ origin: '*', methods: ['POST'], maxAge: 86_400 }));

router.post(
  '/',
  waitlistLimiter,
  validate({ body: joinWaitlistBody }),
  asyncHandler(async (req, res) => {
    res.status(201).json(await joinWaitlist(req.valid.body));
  }),
);

export default router;
