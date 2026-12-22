import express from 'express';
import helmet from 'helmet';
import cookieParser from 'cookie-parser';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { db, getSetting } from './db.js';
import { authRouter, requireAuth, account, SETUP_CODE } from './auth.js';
import { api, syncApplications } from './api.js';

const PORT = Number(process.env.PORT || 3000);
const DEV = process.env.PORTAL_DEV === '1';
const here = path.dirname(fileURLToPath(import.meta.url));
const WEB_DIR = process.env.WEB_DIR || path.resolve(here, '../../web/dist');

const app = express();
app.disable('x-powered-by');
// Real client IP from the reverse proxy (Caddy on the same machine / Docker network) for the sign-in limits.
app.set('trust proxy', 'loopback, linklocal, uniquelocal');

app.use(helmet({
  contentSecurityPolicy: {
    useDefaults: true,
    directives: {
      'default-src': ["'self'"],
      'script-src': ["'self'"],
      'style-src': ["'self'", "'unsafe-inline'"],
      'img-src': ["'self'", 'data:'],
      'connect-src': ["'self'"],
      'frame-ancestors': ["'none'"],
      'form-action': ["'self'"],
      'upgrade-insecure-requests': DEV ? null : [],
    },
  },
  strictTransportSecurity: DEV ? false : { maxAge: 31536000, includeSubDomains: false },
  referrerPolicy: { policy: 'same-origin' },
  crossOriginEmbedderPolicy: false,
}));
app.use((req, res, next) => { res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=()'); next(); });
app.use(cookieParser());
app.use(express.json({ limit: '25mb' }));

// Every API call that changes something must come from this site's own page (header + same origin), on top of SameSite=Strict cookies.
app.use('/api', (req, res, next) => {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method === 'GET' || req.method === 'HEAD') return next();
  if (req.get('x-portal') !== '1') return res.status(403).json({ message: 'Blocked (missing site header).' });
  const origin = req.get('origin');
  if (origin && new URL(origin).host !== req.get('host')) return res.status(403).json({ message: 'Blocked (other site).' });
  next();
});

app.get('/api/health', (req, res) => { db.prepare('SELECT 1').get(); res.json({ ok: true }); });
app.use('/api/auth', authRouter);
app.use('/api', requireAuth, api);
app.use('/api', (req, res) => res.status(404).json({ message: 'Not found.' }));

// The web app (built by Vite). Hashed asset files are cached for a year; index.html never.
if (fs.existsSync(WEB_DIR)) {
  app.use('/assets', express.static(path.join(WEB_DIR, 'assets'), { immutable: true, maxAge: '365d', index: false }));
  app.use(express.static(WEB_DIR, { index: false, maxAge: '1h' }));
  app.get(/^\/(?!api\/).*/, (req, res) => { res.setHeader('Cache-Control', 'no-cache'); res.sendFile(path.join(WEB_DIR, 'index.html')); });
}

// eslint-disable-next-line no-unused-vars
app.use((err, req, res, next) => {
  const status = err.status || err.statusCode || 500;
  if (status >= 500) console.error(err);
  res.status(status).json({ message: status >= 500 ? 'Something went wrong on the server. Please try again.' : err.message });
});

app.listen(PORT, () => {
  console.log(`My Research Portal listening on :${PORT}`);
  if (!account()) {
    console.log('');
    console.log('============================================================');
    console.log(`  FIRST-TIME SET-UP CODE:  ${SETUP_CODE}`);
    console.log('  Open the site and type this code to create your account.');
    if (!process.env.SETUP_CODE) console.log('  (It changes every time the server restarts.)');
    console.log('============================================================');
    console.log('');
  }
});

// Pull the applications sheet once a day if a published sheet link is set and auto-sync is on.
setInterval(() => {
  const p = getSetting('profile', {});
  const last = getSetting('apps.last_sync', null);
  if (account() && p.sync_url && p.auto_sync !== 'off' && (!last || Date.now() - Date.parse(last.at) > 24 * 3600_000)) {
    syncApplications().catch((e) => console.warn('sheet sync failed:', e.message));
  }
}, 30 * 60_000).unref();
