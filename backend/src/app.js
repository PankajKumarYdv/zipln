import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import cors from 'cors';
import rateLimit from 'express-rate-limit';
import helmet from 'helmet';
import authRoutes from './routes/authRoutes.js';
import urlRoutes from './routes/urlRoutes.js';
import apiKeyRoutes from './routes/apiKeyRoutes.js';
import billingRoutes from './routes/billingRoutes.js';
import publicApiRoutes from './routes/publicApiRoutes.js';
import guestRoutes from './routes/guestRoutes.js';
import settingsRoutes from './routes/settingsRoutes.js';
import { redirectByCode } from './controllers/urlController.js';
import { isReservedShortCode } from './services/shortCodeService.js';
import { ensureUploadDir } from './controllers/settingsController.js';
import { parseTrustProxyHops } from './utils/runtimeConfig.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export function createApp() {
  ensureUploadDir();

  const app = express();
  const clientUrl = process.env.CLIENT_URL || (process.env.NODE_ENV === 'production' ? '' : 'http://localhost:5173');
  if (!clientUrl) throw new Error('CLIENT_URL is required in production');
  const allowedOrigin = new URL(clientUrl).origin;
  const trustProxyHops = parseTrustProxyHops(process.env.TRUST_PROXY_HOPS ?? '1');
  if (trustProxyHops === null) throw new Error('TRUST_PROXY_HOPS must be a non-negative integer');
  app.set('trust proxy', trustProxyHops);

  app.use(helmet({
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        baseUri: ["'self'"],
        objectSrc: ["'none'"],
        frameAncestors: ["'none'"],
        scriptSrc: ["'self'"],
        styleSrc: ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
        fontSrc: ["'self'", 'https://fonts.gstatic.com', 'data:'],
        imgSrc: ["'self'", 'data:', 'https:'],
        connectSrc: ["'self'", 'https:'],
        upgradeInsecureRequests: [],
      },
    },
  }));

  app.use(
    cors({
      origin: (origin, callback) => callback(null, !origin || origin === allowedOrigin),
      credentials: true,
    })
  );
  app.use(express.json({ limit: '32kb' }));

  app.use(
    '/uploads',
    express.static(path.join(__dirname, '../uploads'), {
      maxAge: '7d',
      setHeaders(res) {
        res.setHeader('X-Content-Type-Options', 'nosniff');
      },
    })
  );

  app.get('/health', (_req, res) => {
    res.json({ ok: true });
  });

  const publicApiLimiter = rateLimit({
    windowMs:
      Number.parseInt(process.env.PUBLIC_API_RATE_LIMIT_WINDOW_MS, 10) ||
      15 * 60 * 1000,
    max: Number.parseInt(process.env.PUBLIC_API_RATE_LIMIT_MAX, 10) || 100,
    standardHeaders: true,
    legacyHeaders: false,
  });

  const guestShortenLimiter = rateLimit({
    windowMs: 60 * 60 * 1000,
    max: Number.parseInt(process.env.GUEST_SHORTEN_HOURLY_LIMIT, 10) || 40,
    standardHeaders: true,
    legacyHeaders: false,
    message: { message: 'Too many guest shortens, try again later' },
  });

  const redirectLimiter = rateLimit({
    windowMs: Number.parseInt(process.env.REDIRECT_RATE_LIMIT_WINDOW_MS, 10) || 60 * 1000,
    max: Number.parseInt(process.env.REDIRECT_RATE_LIMIT_MAX, 10) || 120,
    standardHeaders: true,
    legacyHeaders: false,
    message: { message: 'Too many redirects. Try again shortly.' },
  });

  app.use('/api/auth', authRoutes);
  app.use('/api/settings', settingsRoutes);
  app.use('/api/urls', urlRoutes);
  app.use('/api/keys', apiKeyRoutes);
  app.use('/api/billing', billingRoutes);
  app.use('/api/guest', guestShortenLimiter, guestRoutes);
  app.use('/api', publicApiLimiter, publicApiRoutes);
  app.get('/', (_req, res) => {
    res.send("Server is working....."); 
  })

  app.get('/:shortCode', (req, res, next) => {
    const { shortCode } = req.params;
    if (isReservedShortCode(shortCode)) {
      return res.status(404).json({ message: 'Not found' });
    }
    return next();
  }, redirectLimiter, redirectByCode);

  app.use((err, _req, res, _next) => {
    console.error(err);
    res.status(500).json({ message: 'Internal server error' });
  });

  return app;
}

export const app = createApp();
