import crypto from 'node:crypto';
import { userPayload } from './authController.js';

const TIERS = {
  '1m': { label: '1 Month', priceInr: 100, months: 1 },
  '6m': { label: '6 Months', priceInr: 500, months: 6 },
  '12m': { label: '1 Year', priceInr: 1000, months: 12 },
};

export async function upgradePro(req, res) {
  if (
    process.env.NODE_ENV !== 'production' &&
    process.env.ENABLE_SIMULATED_BILLING === 'true'
  ) {
    const tier = req.body?.tier || '1m';
    if (!TIERS[tier]) {
      return res.status(400).json({ message: 'Invalid subscription tier' });
    }
    req.user.role = 'pro';
    req.user.proTier = tier;
    const exp = new Date();
    exp.setUTCMonth(exp.getUTCMonth() + TIERS[tier].months);
    req.user.proExpiresAt = exp;
    await req.user.save();
    return res.json({ message: 'Pro activated (simulated)' });
  }
  return res.status(403).json({ message: 'A verified payment is required' });
}

export async function simulateDowngrade(req, res) {
  req.user.role = 'free';
  req.user.proTier = 'none';
  req.user.proExpiresAt = null;
  await req.user.save();
  return res.json({
    message: 'Plan set to Free (simulated)',
    user: userPayload(req.user),
  });
}

export async function pricingList(_req, res) {
  return res.json({
    tiers: Object.entries(TIERS).map(([id, t]) => ({
      id,
      label: t.label,
      priceInr: t.priceInr,
      months: t.months,
    })),
  });
}

export function paymentWebhook(req, res) {
  // TODO: verify the selected payment provider's signature and event before
  // changing a user's role. Never grant access based on caller-supplied data.
  const signature = req.get('payment-signature') || '';
  const secret = process.env.PAYMENT_WEBHOOK_SECRET;
  if (!secret || !/^[a-f\d]{64}$/i.test(signature)) {
    return res.status(401).json({ message: 'Invalid payment signature' });
  }
  const expected = crypto.createHmac('sha256', secret)
    .update(JSON.stringify(req.body || {})).digest('hex');
  const providedBuffer = Buffer.from(signature, 'hex');
  const expectedBuffer = Buffer.from(expected, 'hex');
  if (providedBuffer.length !== expectedBuffer.length ||
      !crypto.timingSafeEqual(providedBuffer, expectedBuffer)) {
    return res.status(401).json({ message: 'Invalid payment signature' });
  }
  return res.status(501).json({ message: 'Payment provider not configured' });
}
