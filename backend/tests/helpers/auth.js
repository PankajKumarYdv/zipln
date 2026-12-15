import jwt from 'jsonwebtoken';
import { User } from '../../src/models/User.js';

export async function createUser(overrides = {}) {
  return User.create({
    name: 'Security Test',
    email: `user-${Math.random().toString(36).slice(2)}@example.test`,
    password: 'CorrectHorse123!',
    ...overrides,
  });
}

export function bearerFor(user) {
  return jwt.sign({ sub: user._id.toString() }, process.env.JWT_SECRET, {
    algorithm: 'HS256',
    expiresIn: '1h',
  });
}
