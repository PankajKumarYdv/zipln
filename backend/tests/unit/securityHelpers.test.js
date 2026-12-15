import jwt from 'jsonwebtoken';
import { jest } from '@jest/globals';
import { validate } from '../../src/middleware/validate.js';
import { ipIsPublic } from '../../src/utils/ipAddress.js';
import { validateRuntimeConfig } from '../../src/utils/runtimeConfig.js';
import { extractClientIp } from '../../src/services/urlService.js';
import { signToken } from '../../src/controllers/authController.js';
import { getPublicBase } from '../../src/controllers/urlController.js';

describe('security helper behavior', () => {
  test('validation middleware returns 400 and calls next only when clean', () => {
    const badReq = { 'express-validator#contexts': [{ errors: [{ msg: 'bad input', path: 'field', location: 'body' }] }] };
    const badRes = { status: jest.fn().mockReturnThis(), json: jest.fn() };
    const next = jest.fn();
    validate(badReq, badRes, next);
    expect(badRes.status).toHaveBeenCalledWith(400);
    expect(next).not.toHaveBeenCalled();

    const goodNext = jest.fn();
    validate({}, {}, goodNext);
    expect(goodNext).toHaveBeenCalledTimes(1);
  });

  test('client IP comes from Express req.ip, never the forwarded header', () => {
    expect(extractClientIp({ ip: '198.51.100.2', headers: { 'x-forwarded-for': '8.8.8.8' } })).toBe('198.51.100.2');
    expect(ipIsPublic('not-an-ip')).toBe(false);
    expect(ipIsPublic('10.0.0.1')).toBe(false);
    expect(ipIsPublic('127.0.0.1')).toBe(false);
    expect(ipIsPublic('8.8.8.8')).toBe(true);
    expect(ipIsPublic('2001:4860:4860::8888')).toBe(true);
    expect(ipIsPublic('fd00::1')).toBe(false);
    expect(ipIsPublic('::ffff:8.8.8.8')).toBe(true);
  });

  test('startup config requires strong JWT and production client origin', () => {
    expect(validateRuntimeConfig({ NODE_ENV: 'production', JWT_SECRET: 'short', CLIENT_URL: '' })).toHaveLength(3);
    expect(validateRuntimeConfig({ NODE_ENV: 'production', JWT_SECRET: 'x'.repeat(32), CLIENT_URL: 'https://zipln.example', PUBLIC_SHORT_URL_BASE: 'https://short.example' })).toEqual([]);
    for (const placeholder of ['a'.repeat(32) + 'change', 'a'.repeat(32) + 'example', 'a'.repeat(32) + 'secret']) {
      expect(validateRuntimeConfig({ NODE_ENV: 'production', JWT_SECRET: placeholder, CLIENT_URL: 'https://zipln.example' })).toContain('JWT_SECRET must not contain placeholder text');
    }
    expect(validateRuntimeConfig({ NODE_ENV: 'test', JWT_SECRET: '', CLIENT_URL: '' })).toEqual([]);
    for (const hops of ['-1', '1.5', 'abc']) {
      expect(validateRuntimeConfig({ NODE_ENV: 'production', JWT_SECRET: 'x'.repeat(32), CLIENT_URL: 'https://zipln.example', PUBLIC_SHORT_URL_BASE: 'https://short.example', TRUST_PROXY_HOPS: hops })).toContain('TRUST_PROXY_HOPS must be a non-negative integer');
    }
    expect(validateRuntimeConfig({ NODE_ENV: 'production', JWT_SECRET: 'x'.repeat(32), CLIENT_URL: 'https://zipln.example' })).toContain('PUBLIC_SHORT_URL_BASE is required in production');
  });

  test('production short URLs cannot fall back to the request Host header', () => {
    const previous = {
      node: process.env.NODE_ENV,
      base: process.env.PUBLIC_SHORT_URL_BASE,
    };
    process.env.NODE_ENV = 'production';
    delete process.env.PUBLIC_SHORT_URL_BASE;
    try {
      expect(() => getPublicBase({ get: jest.fn(() => 'attacker.example'), protocol: 'http' }))
        .toThrow('PUBLIC_SHORT_URL_BASE is required in production');
    } finally {
      process.env.NODE_ENV = previous.node;
      if (previous.base === undefined) delete process.env.PUBLIC_SHORT_URL_BASE;
      else process.env.PUBLIC_SHORT_URL_BASE = previous.base;
    }
  });

  test('JWT is signed with HS256 and rejects alg=none', () => {
    process.env.JWT_SECRET = 'test-only-secret-at-least-32-characters';
    const token = signToken('507f1f77bcf86cd799439011');
    expect(jwt.decode(token, { complete: true }).header.alg).toBe('HS256');
    expect(jwt.verify(token, process.env.JWT_SECRET, { algorithms: ['HS256'] }).sub).toBe('507f1f77bcf86cd799439011');
    const unsigned = `${Buffer.from(JSON.stringify({ alg: 'none', typ: 'JWT' })).toString('base64url')}.${Buffer.from(JSON.stringify({ sub: 'x' })).toString('base64url')}.`;
    expect(() => jwt.verify(unsigned, process.env.JWT_SECRET, { algorithms: ['HS256'] })).toThrow();
  });
});
