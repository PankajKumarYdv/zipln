import jwt from 'jsonwebtoken';
import { validationResult } from 'express-validator';
import { User } from '../models/User.js';
import { normalizeRole } from '../utils/plan.js';

export function signToken(userId) {
  return jwt.sign({ sub: userId }, process.env.JWT_SECRET, {
    algorithm: 'HS256',
    expiresIn: process.env.JWT_EXPIRES_IN || '1h',
  });
}

export function userPayload(user) {
  return {
    id: user._id,
    name: user.name,
    email: user.email,
    role: normalizeRole(user),
    phone: user.phone || '',
    country: user.country || '',
    avatarUrl: user.avatarUrl || '',
    proTier: user.proTier || 'none',
    proExpiresAt: user.proExpiresAt || null,
  };
}

export async function register(req, res) {
  const errors = validationResult(req);
  if (!errors.isEmpty()) {
    return res.status(400).json({ errors: errors.array() });
  }
  const { name, email, password } = req.body;
  try {
    const exists = await User.exists({ email: email.toLowerCase() });
    if (exists) {
      return res.status(409).json({ message: 'Email already registered' });
    }
    const user = await User.create({ name, email, password });
    const token = signToken(user._id.toString());
    return res.status(201).json({
      token,
      user: userPayload(user),
    });
  } catch (e) {
    return res.status(500).json({ message: 'Registration failed' });
  }
}

export async function login(req, res) {
  const errors = validationResult(req);
  if (!errors.isEmpty()) {
    return res.status(400).json({ errors: errors.array() });
  }
  const { email, password } = req.body;
  try {
    const user = await User.findOne({ email: email.toLowerCase() }).select(
      '+password +failedLoginAttempts +loginLockedUntil'
    );
    if (user?.loginLockedUntil && user.loginLockedUntil > new Date()) {
      return res.status(429).json({ message: 'Account temporarily locked. Try again later.' });
    }
    if (!user || !(await user.comparePassword(password))) {
      if (user) {
        user.failedLoginAttempts = (user.failedLoginAttempts || 0) + 1;
        if (user.failedLoginAttempts >= 5) {
          user.failedLoginAttempts = 0;
          user.loginLockedUntil = new Date(Date.now() + 15 * 60 * 1000);
        }
        await user.save();
      }
      return res.status(401).json({ message: 'Invalid email or password' });
    }
    user.failedLoginAttempts = 0;
    user.loginLockedUntil = null;
    await user.save();
    const token = signToken(user._id.toString());
    return res.json({
      token,
      user: userPayload(user),
    });
  } catch {
    return res.status(500).json({ message: 'Login failed' });
  }
}

export async function me(req, res) {
  return res.json({
    user: userPayload(req.user),
  });
}
