import { Router } from 'express';
import { body } from 'express-validator';
import { register, login, me } from '../controllers/authController.js';
import { authRequired, loadUser, composeAuth } from '../middleware/auth.js';
import rateLimit from 'express-rate-limit';
import { validate } from '../middleware/validate.js';
import { loginAttemptLimiter, progressiveLoginDelay } from '../middleware/loginAttemptGuard.js';

const router = Router();
const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 10,
  standardHeaders: true,
  legacyHeaders: false,
  message: { message: 'Too many authentication attempts. Try again later.' },
});

const registerRules = [
  body('name').trim().notEmpty().isLength({ max: 120 }),
  body('email').isEmail().normalizeEmail(),
  body('password').isLength({ min: 8, max: 128 }),
];

const loginRules = [
  body('email').isEmail().normalizeEmail(),
  body('password').notEmpty(),
];

router.post('/register', authLimiter, registerRules, validate, register);
router.post('/login', authLimiter, loginAttemptLimiter, progressiveLoginDelay, loginRules, validate, login);
router.get('/me', ...composeAuth(), me);

export default router;
