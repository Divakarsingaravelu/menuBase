import fs from 'node:fs';
import path from 'node:path';
import cors from 'cors';
import express from 'express';
import { rateLimit } from 'express-rate-limit';
import helmet from 'helmet';
import { env } from './env.js';
import authRoutes from './routes/auth.js';
import billingRoutes from './routes/billing.js';
import brandsRoutes from './routes/brands.js';
import menuRoutes, { UPLOADS_DIR } from './routes/menu.js';
import menuImportRoutes from './routes/menuImport.js';
import publicMenuRoutes from './routes/publicMenu.js';
import schedulesRoutes from './routes/schedules.js';
import syncRoutes from './routes/sync.js';
import teamRoutes from './routes/team.js';

export function createApp() {
  const app = express();
  const isTest = process.env.NODE_ENV === 'test' || Boolean(process.env.VITEST);

  if (env.NODE_ENV === 'production') {
    app.set('trust proxy', 1);
  }

  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'self'"],
          scriptSrc: ["'self'", 'https://checkout.razorpay.com'],
          styleSrc: ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
          fontSrc: ["'self'", 'https://fonts.gstatic.com', 'data:'],
          imgSrc: ["'self'", 'data:', 'https:'],
          frameSrc: ["'self'", 'https://api.razorpay.com', 'https://checkout.razorpay.com'],
          connectSrc: ["'self'", 'https://api.razorpay.com', 'https://lumberjack.razorpay.com'],
        },
      },
      crossOriginEmbedderPolicy: false,
    })
  );

  app.use(
    cors({
      origin(origin, cb) {
        if (!origin || env.ALLOWED_ORIGINS.includes(origin)) {
          cb(null, true);
          return;
        }
        cb(new Error('Origin not allowed by CORS'));
      },
      credentials: true,
      methods: ['GET', 'POST', 'PATCH', 'DELETE', 'OPTIONS'],
      allowedHeaders: ['Content-Type', 'Authorization'],
    })
  );
  app.use(
    express.json({
      limit: '2mb',
      verify: (req, _res, buf) => {
        if (req.url?.startsWith('/api/billing/webhook')) {
          (req as express.Request & { rawBody?: Buffer }).rawBody = Buffer.from(buf);
        }
      },
    })
  );

  if (!isTest) {
    const generalLimiter = rateLimit({
      windowMs: 15 * 60 * 1000,
      max: 400,
      standardHeaders: true,
      legacyHeaders: false,
      message: { error: 'Too many requests. Please slow down and try again.' },
    });
    const authLimiter = rateLimit({
      windowMs: 15 * 60 * 1000,
      max: 30,
      standardHeaders: true,
      legacyHeaders: false,
      message: { error: 'Too many sign-in attempts. Please wait a few minutes.' },
    });
    const ocrLimiter = rateLimit({
      windowMs: 15 * 60 * 1000,
      max: 40,
      standardHeaders: true,
      legacyHeaders: false,
      message: { error: 'Document Intelligence upload limit reached. Try again shortly.' },
    });
    const aiLimiter = rateLimit({
      windowMs: 15 * 60 * 1000,
      max: 60,
      standardHeaders: true,
      legacyHeaders: false,
      message: { error: 'Enhancer request limit reached. Please wait a moment.' },
    });
    const billingLimiter = rateLimit({
      windowMs: 15 * 60 * 1000,
      max: 20,
      standardHeaders: true,
      legacyHeaders: false,
      message: { error: 'Too many billing or backup requests. Please try again later.' },
    });

    app.use('/api', generalLimiter);
    app.use('/api/auth/login', authLimiter);
    app.use('/api/auth/register', authLimiter);
    app.use('/api/auth/backup', billingLimiter);
    app.use('/api/menu-import/analyze', ocrLimiter);
    app.use('/api/menu-items/enhance-description', aiLimiter);
    app.use('/api/billing/checkout', billingLimiter);
    app.use('/api/billing/enterprise-inquiry', billingLimiter);
  }

  app.get('/api/health', (_req, res) => {
    res.json({
      status: 'ok',
      service: 'menubase-api',
      timestamp: new Date().toISOString(),
    });
  });

  app.get('/api/ready', (_req, res) => {
    res.json({ ready: true, timestamp: new Date().toISOString() });
  });

  app.get('/uploads/:filename', (req, res) => {
    const filename = String(req.params.filename || '');
    if (!/^[a-f0-9-]+\.(png|jpg|webp)$/i.test(filename)) {
      res.status(404).json({ error: 'File not found.' });
      return;
    }
    const fullPath = path.join(UPLOADS_DIR, filename);
    if (!fs.existsSync(fullPath)) {
      res.status(404).json({ error: 'File not found.' });
      return;
    }
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Security-Policy', "default-src 'none'");
    res.sendFile(fullPath);
  });

  app.use('/api/public', publicMenuRoutes);
  app.use('/api/auth', authRoutes);
  app.use('/api/billing', billingRoutes);
  app.use('/api/brands', brandsRoutes);
  app.use('/api/menu-items', menuRoutes);
  app.use('/api/menu-import', menuImportRoutes);
  app.use('/api/schedules', schedulesRoutes);
  app.use('/api/sync', syncRoutes);
  app.use('/api/team', teamRoutes);

  // Serve built frontend in production when dist exists
  if (fs.existsSync(env.CLIENT_DIST)) {
    app.use(express.static(env.CLIENT_DIST));
    app.get('*', (req, res, next) => {
      if (req.path.startsWith('/api/')) return next();
      res.sendFile(path.join(env.CLIENT_DIST, 'index.html'));
    });
  }

  app.use((_req, res) => {
    res.status(404).json({ error: 'Endpoint not found.' });
  });

  return app;
}
