import { Router } from 'express';
import { body } from 'express-validator';
import {
  updateProfile,
  updatePassword,
  uploadAvatar,
  deleteAccount,
} from '../controllers/settingsController.js';
import { composeAuth } from '../middleware/auth.js';
import { validate } from '../middleware/validate.js';
import { receiveAndVerifyAvatar } from '../middleware/avatarUpload.js';
import rateLimit from 'express-rate-limit';

const router = Router();
const auth = composeAuth();
const avatarLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 10,
  standardHeaders: true,
  legacyHeaders: false,
  message: { message: 'Too many avatar uploads. Try again later.' },
});

router.patch(
  '/profile',
  ...auth,
  body('name').optional().trim().isLength({ min: 1, max: 120 }),
  body('phone').optional().isString().trim().isLength({ max: 32 }),
  body('country').optional().isString().trim().isLength({ max: 80 }),
  validate,
  updateProfile
);

router.patch(
  '/password',
  ...auth,
  body('currentPassword').notEmpty(),
  body('newPassword').isLength({ min: 8, max: 128 }),
  validate,
  updatePassword
);

router.post(
  '/avatar',
  avatarLimiter,
  ...auth,
  receiveAndVerifyAvatar,
  uploadAvatar
);

router.delete(
  '/account',
  ...auth,
  body('password').notEmpty(),
  validate,
  deleteAccount
);

export default router;
