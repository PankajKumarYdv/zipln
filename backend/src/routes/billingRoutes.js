import { Router } from 'express';
import { body } from 'express-validator';
import {
  upgradePro,
  simulateDowngrade,
  pricingList,
  paymentWebhook,
} from '../controllers/billingController.js';
import { composeAuth } from '../middleware/auth.js';
import { validate } from '../middleware/validate.js';

const router = Router();

router.get('/pricing', pricingList);
router.post('/webhook', paymentWebhook);
router.post(
  '/upgrade',
  ...composeAuth(),
  body('tier').optional().isIn(['1m', '6m', '12m']),
  validate,
  upgradePro
);
router.post('/downgrade', ...composeAuth(), simulateDowngrade);

export default router;
