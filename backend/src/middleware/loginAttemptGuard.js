import { createHash } from 'node:crypto';
import rateLimit from 'express-rate-limit';

const failures = new Map();
const FAILURE_TTL_MS = 15 * 60 * 1000;
const MAX_TRACKED_FAILURES = 5000;

function removeExpiredFailures(now = Date.now()) {
  for (const [key, record] of failures) {
    if (now - record.updatedAt >= FAILURE_TTL_MS) failures.delete(key);
  }
}

function attemptKey(req) {
  const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
  return createHash('sha256').update(`${req.ip || ''}:${email}`).digest('hex');
}

export const loginAttemptLimiter = rateLimit({
  windowMs: FAILURE_TTL_MS,
  max: 20,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: attemptKey,
  message: { message: 'Invalid email or password' },
});

export async function progressiveLoginDelay(req, _res, next) {
  removeExpiredFailures();
  const key = attemptKey(req);
  req.loginAttemptKey = key;
  const record = failures.get(key);
  if (!record || Date.now() - record.updatedAt >= FAILURE_TTL_MS) {
    failures.delete(key);
    return next();
  }
  const delay = Math.min(100 * (2 ** Math.max(0, record.count - 1)), 1000);
  if (delay) await new Promise((resolve) => setTimeout(resolve, delay));
  return next();
}

export function noteLoginFailure(key) {
  removeExpiredFailures();
  const old = failures.get(key);
  const now = Date.now();
  const count = old && now - old.updatedAt < FAILURE_TTL_MS ? old.count + 1 : 1;
  failures.delete(key);
  if (failures.size >= MAX_TRACKED_FAILURES) {
    const oldest = failures.keys().next().value;
    if (oldest) failures.delete(oldest);
  }
  failures.set(key, { count, updatedAt: now });
}

export function clearLoginFailures(key) {
  failures.delete(key);
}
