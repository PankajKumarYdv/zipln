/**
 * Creates or upgrades a Pro user for local testing.
 *
 * Configure SEED_PRO_EMAIL and SEED_PRO_PASSWORD in the environment.
 *
 * Run: npm run seed:pro
 */
import 'dotenv/config';
import mongoose from 'mongoose';
import { connectDb } from '../src/config/db.js';
import { User } from '../src/models/User.js';

const email = process.env.SEED_PRO_EMAIL?.trim().toLowerCase();
const password = process.env.SEED_PRO_PASSWORD;
const name = process.env.SEED_PRO_NAME || 'Pro Tester';
const proExpiresAt = new Date('2099-12-31T23:59:59.000Z');

async function main() {
  if (process.env.NODE_ENV === 'production') {
    console.error('[seed:pro] Refusing to run in production.');
    process.exit(1);
    return;
  }
  if (!email || !password) {
    throw new Error('SEED_PRO_EMAIL and SEED_PRO_PASSWORD are required');
  }
  await connectDb();

  let user = await User.findOne({ email });
  if (user) {
    user.role = 'pro';
    user.proTier = '12m';
    user.proExpiresAt = proExpiresAt;
    if (process.env.SEED_PRO_RESET_PASSWORD === '1') {
      user.password = password;
    }
    await user.save();
    console.log('[seed:pro] Updated existing user to Pro:', email);
    if (process.env.SEED_PRO_RESET_PASSWORD === '1') {
      console.log('[seed:pro] Password updated.');
    } else {
      console.log(
        '[seed:pro] Password unchanged. Set SEED_PRO_RESET_PASSWORD=1 to update it.'
      );
    }
  } else {
    await User.create({
      name,
      email,
      password,
      role: 'pro',
      proTier: '12m',
      proExpiresAt,
    });
    console.log('[seed:pro] Created Pro test user:', email);
  }

  await mongoose.disconnect();
  process.exit(0);
}

main().catch((err) => {
  console.error('[seed:pro] Failed:', err.message);
  process.exit(1);
});
