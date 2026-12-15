import fs from 'node:fs/promises';
import path from 'node:path';
import request from 'supertest';
import { app, createApp } from '../../src/app.js';
import { User } from '../../src/models/User.js';
import { Url } from '../../src/models/Url.js';
import { ClickAnalytics } from '../../src/models/ClickAnalytics.js';
import { ApiKey, hashApiKey } from '../../src/models/ApiKey.js';
import crypto from 'node:crypto';
import { connectTestDatabase, disconnectTestDatabase } from '../helpers/database.js';
import { bearerFor, createUser } from '../helpers/auth.js';
import { getUploadRoot } from '../../src/controllers/settingsController.js';
import { createShortUrl, createGuestShortUrl, findByShortCode, isExpired } from '../../src/services/urlService.js';

beforeAll(connectTestDatabase);
afterEach(async () => {
  await Promise.all([User.deleteMany({}), Url.deleteMany({}), ClickAnalytics.deleteMany({}), ApiKey.deleteMany({})]);
});
afterAll(disconnectTestDatabase);

describe('security regressions', () => {
  test('upgrade cannot grant Pro in production and signature placeholder rejects invalid webhook', async () => {
    const user = await createUser();
    const auth = bearerFor(user);
    const oldEnv = process.env.NODE_ENV;
    process.env.NODE_ENV = 'production';
    try {
      const response = await request(app).post('/api/billing/upgrade').set('Authorization', `Bearer ${auth}`).send({ tier: '12m' });
      expect(response.status).toBe(403);
      expect((await User.findById(user._id)).role).toBe('free');
      expect((await request(app).post('/api/billing/webhook').send({ role: 'pro' })).status).toBe(401);
    } finally {
      process.env.NODE_ENV = oldEnv;
    }
  });

  test('simulated upgrade is opt-in outside production; valid webhook signature reaches placeholder only', async () => {
    const user = await createUser();
    const auth = bearerFor(user);
    const previousEnv = { node: process.env.NODE_ENV, enabled: process.env.ENABLE_SIMULATED_BILLING };
    process.env.NODE_ENV = 'development';
    process.env.ENABLE_SIMULATED_BILLING = 'true';
    try {
      expect((await request(app).post('/api/billing/upgrade').set('Authorization', `Bearer ${auth}`).send({ tier: '1m' })).status).toBe(200);
      expect((await User.findById(user._id)).role).toBe('pro');
    } finally {
      process.env.NODE_ENV = previousEnv.node;
      process.env.ENABLE_SIMULATED_BILLING = previousEnv.enabled;
    }
    const body = { event: 'paid' };
    const secret = 'placeholder-test-secret';
    const signature = crypto.createHmac('sha256', secret).update(JSON.stringify(body)).digest('hex');
    const oldSecret = process.env.PAYMENT_WEBHOOK_SECRET;
    process.env.PAYMENT_WEBHOOK_SECRET = secret;
    try {
      expect((await request(app).post('/api/billing/webhook').set('payment-signature', signature).send(body)).status).toBe(501);
      expect((await User.findById(user._id)).role).toBe('pro');
    } finally {
      process.env.PAYMENT_WEBHOOK_SECRET = oldSecret;
    }
  });

  test('billing pricing, downgrade, invalid tier and invalid signature paths are covered', async () => {
    const user = await createUser({ role: 'pro', proTier: '1m', proExpiresAt: new Date(Date.now() + 60000) });
    const auth = bearerFor(user);
    expect((await request(app).get('/api/billing/pricing')).status).toBe(200);
    const previous = { node: process.env.NODE_ENV, enabled: process.env.ENABLE_SIMULATED_BILLING };
    process.env.NODE_ENV = 'development';
    process.env.ENABLE_SIMULATED_BILLING = 'true';
    try {
      expect((await request(app).post('/api/billing/upgrade').set('Authorization', `Bearer ${auth}`).send({ tier: 'bad' })).status).toBe(400);
    } finally {
      process.env.NODE_ENV = previous.node;
      process.env.ENABLE_SIMULATED_BILLING = previous.enabled;
    }
    const secret = process.env.PAYMENT_WEBHOOK_SECRET;
    process.env.PAYMENT_WEBHOOK_SECRET = 'webhook-test-secret';
    try {
      expect((await request(app).post('/api/billing/webhook').set('payment-signature', 'a'.repeat(64)).send({ event: 'bad' })).status).toBe(401);
    } finally {
      process.env.PAYMENT_WEBHOOK_SECRET = secret;
    }
    expect((await request(app).post('/api/billing/downgrade').set('Authorization', `Bearer ${auth}`).send({})).status).toBe(200);
    expect((await User.findById(user._id)).role).toBe('free');
  });

  test('URL service validates aliases and expiry, normalizes codes and expires links', async () => {
    const free = await createUser();
    const pro = await createUser({ role: 'pro' });
    await expect(createShortUrl({ user: free, originalUrl: 'javascript:alert(1)' })).rejects.toMatchObject({ code: 'INVALID_URL' });
    await expect(createShortUrl({ user: pro, originalUrl: 'https://example.com', customAlias: 'bad alias' })).rejects.toMatchObject({ code: 'INVALID_ALIAS' });
    await expect(createShortUrl({ user: pro, originalUrl: 'https://example.com', expiresAt: 'not-a-date' })).rejects.toMatchObject({ code: 'INVALID_EXPIRY' });
    const link = await createShortUrl({ user: pro, originalUrl: 'https://example.com', customAlias: 'expirycheck', expiresAt: new Date(Date.now() + 60000) });
    expect(isExpired(link)).toBe(false);
    expect(await findByShortCode('EXPIRYCHECK')).toMatchObject({ shortCode: 'expirycheck' });
    expect(await findByShortCode('')).toBeNull();
    expect(await findByShortCode(42)).toBeNull();
    expect(isExpired({ expiresAt: new Date(Date.now() - 1000) })).toBe(true);
    const guest = await createGuestShortUrl('https://guest.example');
    expect(guest.isAnonymous).toBe(true);
  });

  test('free users cannot use Pro features; Pro users can create keys and aliases', async () => {
    const free = await createUser();
    const freeAuth = bearerFor(free);
    expect((await request(app).post('/api/keys').set('Authorization', `Bearer ${freeAuth}`).send({ name: 'x' })).status).toBe(403);
    expect((await request(app).post('/api/urls').set('Authorization', `Bearer ${freeAuth}`).send({ url: 'https://example.com', customAlias: 'freealias' })).status).toBe(403);

    const pro = await createUser({ role: 'pro', proTier: '12m', proExpiresAt: new Date(Date.now() + 86400000) });
    const proAuth = bearerFor(pro);
    expect((await request(app).post('/api/keys').set('Authorization', `Bearer ${proAuth}`).send({ name: 'automation' })).status).toBe(201);
    expect((await request(app).post('/api/urls').set('Authorization', `Bearer ${proAuth}`).send({ url: 'https://example.com', customAlias: 'proalias' })).status).toBe(201);
  });

  test('public API requires a valid hashed key and allows authorized shortening', async () => {
    const pro = await createUser({ role: 'pro' });
    expect((await request(app).post('/api/shorten').set('X-API-Key', 'bad-key').send({ url: 'https://example.com' })).status).toBe(401);
    const raw = 'usk_integration-test-secret-key';
    await ApiKey.create({ userId: pro._id, name: 'test', keyHash: hashApiKey(raw), keyPrefix: raw.slice(0, 12) });
    const response = await request(app).post('/api/shorten').set('X-API-Key', raw).send({ url: 'https://example.com' });
    expect(response.status).toBe(201);
    expect(response.body.shortCode).toBeTruthy();
  });

  test('expired Pro API key is denied and downgrades the account', async () => {
    const expired = await createUser({
      role: 'pro',
      proTier: '1m',
      proExpiresAt: new Date(Date.now() - 1000),
    });
    const raw = 'usk_expired-pro-integration-key';
    await ApiKey.create({ userId: expired._id, name: 'expired', keyHash: hashApiKey(raw), keyPrefix: raw.slice(0, 12) });

    const response = await request(app)
      .post('/api/shorten')
      .set('X-API-Key', raw)
      .send({ url: 'https://example.com' });

    expect(response.status).toBe(403);
    expect((await User.findById(expired._id)).toObject()).toMatchObject({
      role: 'free',
      proTier: 'none',
      proExpiresAt: null,
    });
  });

  test('wrong URL protocol is rejected and URL/analytics ownership remains enforced', async () => {
    const owner = await createUser();
    const other = await createUser();
    const ownerAuth = bearerFor(owner);
    const otherAuth = bearerFor(other);
    expect((await request(app).post('/api/urls').set('Authorization', `Bearer ${ownerAuth}`).send({ url: 'javascript:alert(1)' })).status).toBe(400);
    const created = await request(app).post('/api/urls').set('Authorization', `Bearer ${ownerAuth}`).send({ url: 'https://example.com' });
    const urlId = created.body.url.id;
    const redirect = await request(app).get(`/${created.body.url.shortCode}`).set('Accept', 'text/plain');
    expect(redirect.status).toBe(302);
    expect(redirect.headers.location).toBe('https://example.com');
    expect(await ClickAnalytics.countDocuments({ urlId })).toBe(1);
    expect((await request(app).get(`/api/urls/${urlId}/stats/summary`).set('Authorization', `Bearer ${otherAuth}`)).status).toBe(404);
    expect((await request(app).delete(`/api/urls/${urlId}`).set('Authorization', `Bearer ${otherAuth}`)).status).toBe(404);
  });

  test('redirect rate limit permits normal requests then returns 429', async () => {
    const previous = {
      window: process.env.REDIRECT_RATE_LIMIT_WINDOW_MS,
      max: process.env.REDIRECT_RATE_LIMIT_MAX,
    };
    process.env.REDIRECT_RATE_LIMIT_WINDOW_MS = '60000';
    process.env.REDIRECT_RATE_LIMIT_MAX = '2';
    const limitedApp = createApp();
    process.env.REDIRECT_RATE_LIMIT_WINDOW_MS = previous.window;
    process.env.REDIRECT_RATE_LIMIT_MAX = previous.max;
    const link = await createGuestShortUrl('https://rate-limit.example');

    expect((await request(limitedApp).get(`/${link.shortCode}`)).status).toBe(302);
    expect((await request(limitedApp).get(`/${link.shortCode}`)).status).toBe(302);
    expect((await request(limitedApp).get(`/${link.shortCode}`)).status).toBe(429);
  });

  test('concurrent redirects atomically preserve every click count increment', async () => {
    const link = await createGuestShortUrl('https://concurrent-clicks.example');
    const requests = Array.from({ length: 100 }, () => request(app)
      .get(`/${link.shortCode}`)
      .set('Accept', 'text/plain'));

    const responses = await Promise.all(requests);
    expect(responses.every((response) => response.status === 302)).toBe(true);
    expect(await ClickAnalytics.countDocuments({ urlId: link._id })).toBe(100);
    const stored = await Url.findById(link._id);
    expect(stored.clickCount).toBe(100);
  });

  test('free analytics exposes at most five nonsensitive preview rows', async () => {
    const owner = await createUser();
    const auth = bearerFor(owner);
    const created = await request(app).post('/api/urls').set('Authorization', `Bearer ${auth}`).send({ url: 'https://preview.example' });
    const urlId = created.body.url.id;
    await ClickAnalytics.insertMany(Array.from({ length: 7 }, (_, index) => ({
      urlId,
      shortCode: created.body.url.shortCode,
      clickedAt: new Date(Date.now() - index * 1000),
      ip: '203.0.113.8',
      userAgent: 'sensitive user agent',
      isp: 'private isp',
      location: 'private location',
      country: 'private country',
      vpnLikely: true,
      whoisSummary: 'private whois',
    })));

    const response = await request(app)
      .get(`/api/urls/${urlId}/stats/activity?page=2&limit=50`)
      .set('Authorization', `Bearer ${auth}`);

    expect(response.status).toBe(200);
    expect(response.body.events).toHaveLength(5);
    expect(response.body.pagination).toMatchObject({ page: 1, totalPages: 1, hasNext: false });
    for (const event of response.body.events) {
      for (const field of ['ip', 'userAgent', 'isp', 'location', 'country', 'vpnLikely', 'whoisSummary']) {
        expect(event).not.toHaveProperty(field);
      }
    }
  });

  test('missing accounts and expired Pro sessions cannot use protected features', async () => {
    const removedId = '507f1f77bcf86cd799439011';
    expect((await request(app).get('/api/auth/me').set('Authorization', `Bearer ${bearerFor({ _id: removedId })}`)).status).toBe(401);
    const expired = await createUser({ role: 'pro', proTier: '1m', proExpiresAt: new Date(Date.now() - 1000) });
    const response = await request(app).get('/api/keys').set('Authorization', `Bearer ${bearerFor(expired)}`);
    expect(response.status).toBe(403);
    expect((await User.findById(expired._id)).role).toBe('free');
  });

  test('login locks after five failures and auth limiter returns 429 on attempt eleven', async () => {
    await createUser({ email: 'lockout@example.test' });
    const attempts = () => request(app).post('/api/auth/login').set('X-Forwarded-For', '198.51.100.40').send({ email: 'lockout@example.test', password: 'wrong-password' });
    for (let i = 0; i < 5; i += 1) expect((await attempts()).status).toBe(401);
    expect((await attempts()).status).toBe(401); // generic account lockout response
    for (let i = 0; i < 4; i += 1) expect((await attempts()).status).toBe(401);
    const rateLimited = await attempts();
    expect(rateLimited.status).toBe(429);
    expect(rateLimited.body.message).toMatch(/authentication attempts/i);
  });

  test('concurrent failed logins atomically increment attempts and lock generically', async () => {
    const user = await createUser({ email: 'parallel-login@example.test' });
    const responses = await Promise.all(Array.from({ length: 5 }, (_, index) => request(app)
      .post('/api/auth/login')
      .set('X-Forwarded-For', `198.51.100.${60 + index}`)
      .send({ email: 'parallel-login@example.test', password: 'wrong-password' })));

    expect(responses.every((response) => response.status === 401)).toBe(true);
    const stored = await User.findById(user._id).select('+failedLoginAttempts +loginLockedUntil');
    expect(stored.failedLoginAttempts).toBe(0);
    expect(stored.loginLockedUntil.getTime()).toBeGreaterThan(Date.now());
    const locked = await request(app).post('/api/auth/login')
      .set('X-Forwarded-For', '198.51.100.70')
      .send({ email: 'parallel-login@example.test', password: 'CorrectHorse123!' });
    expect(locked.status).toBe(401);
    expect(locked.body.message).toBe('Invalid email or password');
  });

  test('register and login return bearer token; protected route rejects missing token', async () => {
    const registration = await request(app).post('/api/auth/register').set('X-Forwarded-For', '198.51.100.41').send({ name: 'New User', email: 'new@example.test', password: 'LongPassword123!' });
    expect(registration.status).toBe(201);
    expect(registration.body.token).toBeTruthy();
    expect((await request(app).get('/api/auth/me')).status).toBe(401);
    const login = await request(app).post('/api/auth/login').set('X-Forwarded-For', '198.51.100.42').send({ email: 'new@example.test', password: 'LongPassword123!' });
    expect(login.status).toBe(200);
    expect((await request(app).get('/api/auth/me').set('Authorization', `Bearer ${login.body.token}`)).status).toBe(200);
  });

  test('avatar verifies magic bytes, ignores filename, rejects SVG/fake image and oversize', async () => {
    const user = await createUser();
    const auth = bearerFor(user);
    const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=', 'base64');
    const valid = await request(app).post('/api/settings/avatar').set('Authorization', `Bearer ${auth}`).attach('avatar', png, { filename: 'attacker.svg', contentType: 'image/svg+xml' });
    expect(valid.status).toBe(200);
    expect(valid.body.user.avatarUrl).toMatch(/^\/uploads\/avatars\/[0-9a-f-]+\.png$/i);
    const storedName = path.basename(valid.body.user.avatarUrl);
    expect(storedName).not.toBe('attacker.svg');
    await fs.access(path.join(getUploadRoot(), storedName));

    expect((await request(app).post('/api/settings/avatar').set('Authorization', `Bearer ${auth}`).attach('avatar', Buffer.from('<svg/>'), { filename: 'x.png', contentType: 'image/png' })).status).toBe(400);
    expect((await request(app).post('/api/settings/avatar').set('Authorization', `Bearer ${auth}`).attach('avatar', Buffer.from('<svg/>'), { filename: 'x.svg', contentType: 'image/svg+xml' })).status).toBe(400);
    expect((await request(app).post('/api/settings/avatar').set('Authorization', `Bearer ${auth}`).attach('avatar', Buffer.alloc(2 * 1024 * 1024 + 1), { filename: 'big.png', contentType: 'image/png' })).status).toBe(413);
    const tooManyFields = request(app).post('/api/settings/avatar').set('Authorization', `Bearer ${auth}`);
    for (let index = 0; index < 6; index += 1) tooManyFields.field(`field${index}`, 'x');
    expect((await tooManyFields).status).toBe(400);
    const tooManyParts = request(app).post('/api/settings/avatar').set('Authorization', `Bearer ${auth}`)
      .attach('avatar', png, { filename: 'parts.png', contentType: 'image/png' });
    for (let index = 0; index < 6; index += 1) tooManyParts.field(`part${index}`, 'x');
    expect((await tooManyParts).status).toBe(400);
    expect((await request(app).post('/api/settings/avatar').set('Authorization', `Bearer ${auth}`)
      .field('long', 'x'.repeat(1025))).status).toBe(400);
    expect((await request(app).post('/api/settings/avatar').set('Authorization', `Bearer ${auth}`)
      .attach('avatar', png, { filename: 'one.png', contentType: 'image/png' })
      .attach('avatar', png, { filename: 'two.png', contentType: 'image/png' })).status).toBe(400);
    await fs.unlink(path.join(getUploadRoot(), storedName)).catch(() => {});
  });

  test('account deletion rejects missing and incorrect passwords and accepts the correct one', async () => {
    const user = await createUser();
    const auth = bearerFor(user);
    expect((await request(app).delete('/api/settings/account').set('Authorization', `Bearer ${auth}`).send({})).status).toBe(400);
    expect((await request(app).delete('/api/settings/account').set('Authorization', `Bearer ${auth}`).send({ password: 'wrong' })).status).toBe(400);
    expect((await request(app).delete('/api/settings/account').set('Authorization', `Bearer ${auth}`).send({ password: 'CorrectHorse123!' })).status).toBe(204);
    expect(await User.findById(user._id)).toBeNull();
  });

  test('CORS denies other origins and Helmet publishes CSP', async () => {
    const denied = await request(app).get('/health').set('Origin', 'https://evil.example');
    expect(denied.headers['access-control-allow-origin']).toBeUndefined();
    const headers = await request(app).get('/health').set('Origin', 'http://localhost:5173');
    expect(headers.headers['access-control-allow-origin']).toBe('http://localhost:5173');
    expect(headers.headers['content-security-policy']).toContain("default-src 'self'");
    expect((await request(app).get('/')).text).toContain('Server is working');
  });

  test('invalid profile, API key, and URL validation returns 400', async () => {
    const user = await createUser();
    const auth = bearerFor(user);
    expect((await request(app).patch('/api/settings/profile').set('Authorization', `Bearer ${auth}`).send({ name: '' })).status).toBe(400);
    const pro = await createUser({ role: 'pro' });
    expect((await request(app).post('/api/keys').set('Authorization', `Bearer ${bearerFor(pro)}`).send({ name: 42 })).status).toBe(400);
    expect((await request(app).post('/api/guest/shorten').send({ url: '' })).status).toBe(400);
  });
});
