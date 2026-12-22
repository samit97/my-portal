/**
 * Sign-in for the one owner of this portal.
 * - Password hashed with scrypt (Node's own crypto, no native add-on).
 * - Server-side sessions: the browser gets a random token in an HttpOnly, SameSite=Strict cookie; the database keeps only its SHA-256.
 *   "Keep me signed in" = 30 days, renewed while you use it (max 180 days); otherwise the cookie ends with the browser and 12 h idle.
 * - Optional 2-step sign-in: authenticator app (TOTP, RFC 6238) + 10 one-time backup codes.
 * - Failed sign-ins are slowed down: 8 per IP and 100 overall in 15 minutes, then 429.
 */
import crypto from 'node:crypto';
import express from 'express';
import QRCode from 'qrcode';
import { db, audit } from './db.js';

const COOKIE = 'mp_sid';
const DAY = 86_400_000;
const REMEMBER_DAYS = Number(process.env.SESSION_DAYS || 30);
const MAX_DAYS = 180;
const SHORT_HOURS = 12;
const SECURE_COOKIE = process.env.COOKIE_SECURE !== 'false';
const ISSUER = process.env.TOTP_ISSUER || 'My Research Portal';

// ---------------------------------------------------------------- helpers
const sha256 = (s) => crypto.createHash('sha256').update(s).digest('hex');
const now = () => Date.now();
const iso = (ms) => new Date(ms).toISOString().replace('T', ' ').slice(0, 19);
const httpError = (status, message) => Object.assign(new Error(message), { status });

export function hashPassword(pw) {
  const salt = crypto.randomBytes(16);
  const hash = crypto.scryptSync(pw, salt, 64, { N: 32768, r: 8, p: 1, maxmem: 64 * 1024 * 1024 });
  return `scrypt$32768$8$1$${salt.toString('base64')}$${hash.toString('base64')}`;
}
export function checkPassword(pw, stored) {
  const [alg, N, r, p, salt, hash] = String(stored).split('$');
  if (alg !== 'scrypt') return false;
  const want = Buffer.from(hash, 'base64');
  const got = crypto.scryptSync(pw, Buffer.from(salt, 'base64'), want.length, { N: +N, r: +r, p: +p, maxmem: 64 * 1024 * 1024 });
  return crypto.timingSafeEqual(want, got);
}
export function passwordProblem(pw) {
  if (typeof pw !== 'string' || pw.length < 10) return 'Use at least 10 characters.';
  if (pw.length > 200) return 'That password is too long.';
  if (/^(.)\1+$/.test(pw) || /^(0123456789|1234567890|password\d*|qwerty\w*)$/i.test(pw)) return 'That password is too easy to guess.';
  return null;
}

// ---------------------------------------------------------------- TOTP
const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
function base32(buf) {
  let bits = 0, value = 0, out = '';
  for (const b of buf) { value = (value << 8) | b; bits += 8; while (bits >= 5) { out += B32[(value >>> (bits - 5)) & 31]; bits -= 5; } }
  if (bits > 0) out += B32[(value << (5 - bits)) & 31];
  return out;
}
function unbase32(s) {
  const clean = s.replace(/=+$/, '').toUpperCase();
  let bits = 0, value = 0; const out = [];
  for (const ch of clean) { const i = B32.indexOf(ch); if (i < 0) continue; value = (value << 5) | i; bits += 5; if (bits >= 8) { out.push((value >>> (bits - 8)) & 255); bits -= 8; } }
  return Buffer.from(out);
}
function totpAt(secret, step) {
  const msg = Buffer.alloc(8); msg.writeBigUInt64BE(BigInt(step));
  const h = crypto.createHmac('sha1', unbase32(secret)).update(msg).digest();
  const o = h[h.length - 1] & 15;
  return String(((h.readUInt32BE(o) & 0x7fffffff) % 1_000_000)).padStart(6, '0');
}
/** Returns the matched time step (±1 step = ±30 s clock drift), or 0. A step already used is refused (no replay). */
function checkTotp(secret, code, lastStep) {
  const c = String(code || '').replace(/\D/g, '');
  if (c.length !== 6) return 0;
  const step = Math.floor(now() / 30_000);
  for (const s of [step, step - 1, step + 1]) {
    if (s <= lastStep) continue;
    const want = Buffer.from(totpAt(secret, s));
    if (crypto.timingSafeEqual(want, Buffer.from(c))) return s;
  }
  return 0;
}
function newBackupCodes() {
  const codes = Array.from({ length: 10 }, () => crypto.randomBytes(5).toString('hex').replace(/(.{5})/, '$1-'));
  return { codes, hashes: codes.map((c) => sha256(c.replace(/-/g, ''))) };
}
/** True (and the code is used up) if `code` is one of the unused backup codes. */
function useBackupCode(acct, code) {
  const c = String(code || '').toLowerCase().replace(/[^0-9a-f]/g, '');
  if (c.length !== 10) return false;
  const hashes = JSON.parse(acct.backup_codes || '[]');
  const i = hashes.indexOf(sha256(c));
  if (i < 0) return false;
  hashes.splice(i, 1);
  db.prepare('UPDATE account SET backup_codes = ? WHERE id = 1').run(JSON.stringify(hashes));
  return true;
}

// ---------------------------------------------------------------- sessions
export const account = () => db.prepare('SELECT * FROM account WHERE id = 1').get();

function startSession(req, res, { remember, stage }) {
  const token = crypto.randomBytes(32).toString('base64url');
  const ttl = stage === '2fa' ? 10 * 60_000 : remember ? REMEMBER_DAYS * DAY : SHORT_HOURS * 3600_000;
  db.prepare('INSERT INTO sessions(id, expires_at, remember, stage, user_agent, ip) VALUES (?, ?, ?, ?, ?, ?)')
    .run(sha256(token), iso(now() + ttl), remember ? 1 : 0, stage, String(req.get('user-agent') || '').slice(0, 300), req.ip);
  res.cookie(COOKIE, token, {
    httpOnly: true, secure: SECURE_COOKIE, sameSite: 'strict', path: '/',
    ...(remember && stage === 'full' ? { maxAge: MAX_DAYS * DAY } : {}),
  });
}
function endSession(req, res) {
  const t = req.cookies?.[COOKIE];
  if (t) db.prepare('DELETE FROM sessions WHERE id = ?').run(sha256(t));
  res.clearCookie(COOKIE, { httpOnly: true, secure: SECURE_COOKIE, sameSite: 'strict', path: '/' });
}
function findSession(req) {
  const t = req.cookies?.[COOKIE];
  if (!t || t.length > 100) return null;
  const s = db.prepare('SELECT * FROM sessions WHERE id = ?').get(sha256(t));
  if (!s) return null;
  if (Date.parse(s.expires_at + 'Z') < now() || Date.parse(s.created_at + 'Z') < now() - MAX_DAYS * DAY) {
    db.prepare('DELETE FROM sessions WHERE id = ?').run(s.id);
    return null;
  }
  return s;
}

/** Express middleware: only the signed-in owner gets through. Also renews the session (sliding expiry). */
export function requireAuth(req, res, next) {
  const s = findSession(req);
  if (!s || s.stage !== 'full') return res.status(401).json({ message: 'Please sign in.' });
  if (now() - Date.parse(s.last_seen + 'Z') > 60_000) {
    const ttl = s.remember ? REMEMBER_DAYS * DAY : SHORT_HOURS * 3600_000;
    db.prepare("UPDATE sessions SET last_seen = datetime('now'), expires_at = ? WHERE id = ?").run(iso(now() + ttl), s.id);
  }
  req.session = s;
  next();
}

// ---------------------------------------------------------------- rate limit
const WINDOW = 15 * 60_000;
function tooManyFailures(ip) {
  db.prepare('DELETE FROM login_attempts WHERE at < ?').run(now() - WINDOW);
  const byIp = db.prepare('SELECT COUNT(*) n FROM login_attempts WHERE ok = 0 AND ip = ?').get(ip).n;
  const all = db.prepare('SELECT COUNT(*) n FROM login_attempts WHERE ok = 0').get().n;
  return byIp >= 8 || all >= 100;
}
const noteAttempt = (ip, ok) => db.prepare('INSERT INTO login_attempts(at, ip, ok) VALUES (?, ?, ?)').run(now(), ip, ok ? 1 : 0);
const slow = () => new Promise((r) => setTimeout(r, 400 + Math.random() * 300));

// ---------------------------------------------------------------- first-time setup code
// Printed in the server log at start-up while no account exists, so only someone with access to the server can create the account.
export const SETUP_CODE = process.env.SETUP_CODE || crypto.randomBytes(6).toString('hex').toUpperCase().replace(/(.{4})(?=.)/g, '$1-');

// ---------------------------------------------------------------- routes
export const authRouter = express.Router();

authRouter.get('/status', (req, res) => {
  const a = account();
  const s = findSession(req);
  res.json({
    setup: !a,
    signedIn: !!s && s.stage === 'full',
    waitingFor2fa: !!s && s.stage === '2fa',
    name: s && s.stage === 'full' ? a?.name : undefined,
  });
});

authRouter.post('/setup', async (req, res) => {
  if (account()) throw httpError(409, 'The account already exists. Please sign in.');
  const { code, name, email, password } = req.body || {};
  if (tooManyFailures(req.ip)) throw httpError(429, 'Too many tries. Wait 15 minutes.');
  const given = String(code || '').toUpperCase().replace(/[^0-9A-F]/g, '');
  const want = SETUP_CODE.toUpperCase().replace(/[^0-9A-F]/g, '');
  if (!given || given.length !== want.length || !crypto.timingSafeEqual(Buffer.from(given), Buffer.from(want))) {
    noteAttempt(req.ip, false); await slow();
    throw httpError(403, 'That set-up code is not right. Find it in the server log (see the guide).');
  }
  if (!String(name || '').trim() || !/^\S+@\S+\.\S+$/.test(String(email || ''))) throw httpError(400, 'Please give your name and e-mail.');
  const p = passwordProblem(password);
  if (p) throw httpError(400, p);
  db.prepare('INSERT INTO account(id, name, email, pw_hash) VALUES (1, ?, ?, ?)').run(String(name).trim().slice(0, 120), String(email).trim().toLowerCase().slice(0, 200), hashPassword(password));
  audit('account.created', req.ip);
  startSession(req, res, { remember: true, stage: 'full' });
  res.json({ ok: true });
});

authRouter.post('/login', async (req, res) => {
  const a = account();
  if (!a) throw httpError(409, 'No account yet. Set it up first.');
  if (tooManyFailures(req.ip)) { audit('login.blocked', req.ip); throw httpError(429, 'Too many wrong tries. Wait 15 minutes and try again.'); }
  const { email, password, remember } = req.body || {};
  const emailOk = String(email || '').trim().toLowerCase() === a.email;
  const pwOk = checkPassword(String(password || ''), a.pw_hash); // always run, so timing does not reveal the e-mail
  if (!emailOk || !pwOk) {
    noteAttempt(req.ip, false); audit('login.failed', req.ip); await slow();
    throw httpError(401, 'E-mail or password is not right.');
  }
  endSession(req, res);
  if (a.totp_on) {
    startSession(req, res, { remember: !!remember, stage: '2fa' });
    return res.json({ needs2fa: true });
  }
  noteAttempt(req.ip, true); audit('login.ok', req.ip, req.get('user-agent'));
  startSession(req, res, { remember: !!remember, stage: 'full' });
  res.json({ ok: true });
});

authRouter.post('/login/2fa', async (req, res) => {
  const s = findSession(req);
  if (!s || s.stage !== '2fa') throw httpError(401, 'Please sign in again.');
  if (tooManyFailures(req.ip)) throw httpError(429, 'Too many wrong tries. Wait 15 minutes and try again.');
  const a = account();
  const { code } = req.body || {};
  const step = checkTotp(a.totp_secret, code, a.totp_last_step);
  let ok = false;
  if (step) { db.prepare('UPDATE account SET totp_last_step = ? WHERE id = 1').run(step); ok = true; }
  else if (useBackupCode(a, code)) { ok = true; audit('2fa.backup_code_used', req.ip); }
  if (!ok) { noteAttempt(req.ip, false); audit('2fa.failed', req.ip); await slow(); throw httpError(401, 'That code is not right. Check your authenticator app, or use a backup code.'); }
  noteAttempt(req.ip, true); audit('login.ok', req.ip, '2-step; ' + req.get('user-agent'));
  db.prepare('DELETE FROM sessions WHERE id = ?').run(s.id); // new token after the second step
  startSession(req, res, { remember: !!s.remember, stage: 'full' });
  res.json({ ok: true });
});

authRouter.post('/logout', (req, res) => { endSession(req, res); res.json({ ok: true }); });

// ---- everything below needs a full sign-in
authRouter.use(requireAuth);

authRouter.get('/me', (req, res) => {
  const a = account();
  res.json({ name: a.name, email: a.email, totpOn: !!a.totp_on, backupCodesLeft: JSON.parse(a.backup_codes || '[]').length, pwChangedAt: a.pw_changed_at });
});

authRouter.patch('/me', (req, res) => {
  const { name, email } = req.body || {};
  if (name !== undefined) { if (!String(name).trim()) throw httpError(400, 'Name cannot be empty.'); db.prepare('UPDATE account SET name = ? WHERE id = 1').run(String(name).trim().slice(0, 120)); }
  if (email !== undefined) { if (!/^\S+@\S+\.\S+$/.test(String(email))) throw httpError(400, 'That e-mail does not look right.'); db.prepare('UPDATE account SET email = ? WHERE id = 1').run(String(email).trim().toLowerCase().slice(0, 200)); }
  res.json({ ok: true });
});

authRouter.post('/password', async (req, res) => {
  const { current, next } = req.body || {};
  const a = account();
  if (!checkPassword(String(current || ''), a.pw_hash)) { await slow(); throw httpError(400, 'Your current password is not right.'); }
  const p = passwordProblem(next);
  if (p) throw httpError(400, p);
  db.prepare("UPDATE account SET pw_hash = ?, pw_changed_at = datetime('now') WHERE id = 1").run(hashPassword(next));
  db.prepare('DELETE FROM sessions WHERE id != ?').run(req.session.id);
  audit('password.changed', req.ip);
  res.json({ ok: true });
});

authRouter.get('/sessions', (req, res) => {
  const rows = db.prepare("SELECT id, created_at, last_seen, remember, user_agent, ip FROM sessions WHERE stage = 'full' ORDER BY last_seen DESC").all();
  res.json(rows.map((r) => ({ ...r, id: r.id.slice(0, 16), current: r.id === req.session.id })));
});
authRouter.delete('/sessions/:id', (req, res) => {
  const id = String(req.params.id);
  if (!/^[0-9a-f]{16}$/.test(id)) throw httpError(400, 'Bad id.');
  db.prepare("DELETE FROM sessions WHERE substr(id, 1, 16) = ? AND id != ?").run(id, req.session.id);
  res.json({ ok: true });
});
authRouter.post('/sessions/others', (req, res) => {
  db.prepare('DELETE FROM sessions WHERE id != ?').run(req.session.id);
  audit('sessions.others_ended', req.ip);
  res.json({ ok: true });
});

authRouter.get('/activity', (req, res) => {
  res.json(db.prepare("SELECT at, event, ip, detail FROM audit ORDER BY id DESC LIMIT 50").all());
});

// 2-step sign-in
authRouter.post('/2fa/start', async (req, res) => {
  const a = account();
  if (!checkPassword(String(req.body?.password || ''), a.pw_hash)) { await slow(); throw httpError(400, 'Your password is not right.'); }
  if (a.totp_on) throw httpError(409, '2-step sign-in is already on.');
  const secret = base32(crypto.randomBytes(20));
  db.prepare('UPDATE account SET totp_secret = ? WHERE id = 1').run(secret);
  const url = `otpauth://totp/${encodeURIComponent(ISSUER)}:${encodeURIComponent(a.email)}?secret=${secret}&issuer=${encodeURIComponent(ISSUER)}&algorithm=SHA1&digits=6&period=30`;
  res.json({ secret: secret.replace(/(.{4})/g, '$1 ').trim(), qr: await QRCode.toDataURL(url, { margin: 1, width: 220 }) });
});
authRouter.post('/2fa/enable', (req, res) => {
  const a = account();
  if (!a.totp_secret || a.totp_on) throw httpError(409, 'Start again.');
  const step = checkTotp(a.totp_secret, req.body?.code, 0);
  if (!step) throw httpError(400, 'That code is not right. Type the 6 digits your app shows now.');
  const { codes, hashes } = newBackupCodes();
  db.prepare('UPDATE account SET totp_on = 1, totp_last_step = ?, backup_codes = ? WHERE id = 1').run(step, JSON.stringify(hashes));
  db.prepare('DELETE FROM sessions WHERE id != ?').run(req.session.id);
  audit('2fa.enabled', req.ip);
  res.json({ backupCodes: codes });
});
authRouter.post('/2fa/disable', async (req, res) => {
  const a = account();
  if (!checkPassword(String(req.body?.password || ''), a.pw_hash)) { await slow(); throw httpError(400, 'Your password is not right.'); }
  db.prepare("UPDATE account SET totp_on = 0, totp_secret = NULL, backup_codes = '[]' WHERE id = 1").run();
  audit('2fa.disabled', req.ip);
  res.json({ ok: true });
});
authRouter.post('/2fa/backup-codes', (req, res) => {
  const a = account();
  if (!a.totp_on) throw httpError(409, '2-step sign-in is off.');
  const step = checkTotp(a.totp_secret, req.body?.code, a.totp_last_step);
  if (!step) throw httpError(400, 'That code is not right.');
  const { codes, hashes } = newBackupCodes();
  db.prepare('UPDATE account SET totp_last_step = ?, backup_codes = ? WHERE id = 1').run(step, JSON.stringify(hashes));
  audit('2fa.new_backup_codes', req.ip);
  res.json({ backupCodes: codes });
});

// exported for tests / CLI
export const _totp = { totpAt, base32 };
