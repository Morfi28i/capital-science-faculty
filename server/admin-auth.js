import crypto from 'node:crypto';
import { FieldValue } from 'firebase-admin/firestore';
import { mailConfigured, sendAuthEmail } from '../mail.js';

import {
  adminLoginRate,
  body,
  clientIp,
  json,
  linkOrigin,
  sameOrigin,
  visitorAllowed,
  withinRate,
} from './core.js';
import { audit, firebase, firebaseConfigured } from './firebase.js';
import { PROFILE_NOTICE_TO } from './notify.js';

const ADMIN_SESSION_MS = 8 * 60 * 60_000;
// A password changed from the dashboard is kept as a scrypt hash in Firestore syncSecrets/admin and wins over
// ADMIN_PASSWORD. Deleting that document (Firebase console) brings the Render password back if it is forgotten.
let savedAdmin = null,
  savedAdminAt = 0;
async function loadSavedAdmin(force = false) {
  if (!firebaseConfigured() || (!force && Date.now() - savedAdminAt < 5 * 60_000)) return;
  savedAdminAt = Date.now();
  try {
    const doc = await firebase().db.collection('syncSecrets').doc('admin').get();
    const d = doc.exists ? doc.data() : null;
    savedAdmin = d?.hash && d?.salt ? { hash: d.hash, salt: d.salt } : null;
  } catch (error) {
    console.error('Reading the saved admin password failed:', error.message);
  }
}
const adminConfigured = () => Boolean(savedAdmin || process.env.ADMIN_PASSWORD);
const hashAdminPassword = (password, salt) =>
  crypto.scryptSync(String(password).normalize('NFC'), Buffer.from(salt, 'hex'), 64).toString('hex');
function adminPasswordMatches(password) {
  if (savedAdmin) {
    const a = Buffer.from(hashAdminPassword(password, savedAdmin.salt), 'hex'),
      b = Buffer.from(savedAdmin.hash, 'hex');
    return a.length === b.length && crypto.timingSafeEqual(a, b);
  }
  // Compare fixed-length digests so the comparison time does not reveal the password length.
  const digest = (value) => crypto.createHash('sha256').update(String(value)).digest();
  return crypto.timingSafeEqual(digest(password), digest(process.env.ADMIN_PASSWORD || ''));
}
// The saved hash is part of the signing key, so changing the password signs out every other device.
const adminSigningKey = () =>
  (process.env.ADMIN_SESSION_SECRET || process.env.ADMIN_PASSWORD || '') + (savedAdmin?.hash || '');
const adminCookie = () => {
  const token = crypto.randomBytes(32).toString('hex'),
    issued = String(Date.now());
  // Kept for the whole session lifetime, so a reload or a reopened phone browser stays signed in.
  return `admin_session=${token}.${issued}.${signAdminToken(`${token}.${issued}`)}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${ADMIN_SESSION_MS / 1000}${secureCookie()}`;
};
const adminPasswordRate = new Map(),
  adminResetRate = new Map();
// The dashboard's "forgot password" email goes to the site owner, never to an address typed on the page.
const adminResetTo = () => process.env.ADMIN_RESET_EMAIL || PROFILE_NOTICE_TO;
const maskEmail = (email) => email.replace(/^(.{2})[^@]*(@.*)$/, '$1•••$2');
const adminPasswordProblem = (next) =>
  next.length < 10 || next.length > 200 || !/\p{L}/u.test(next) || !/\p{N}/u.test(next)
    ? { error: 'The new password needs 10+ characters with letters and numbers.', code: 'weak' }
    : adminPasswordMatches(next)
      ? { error: 'The new password is the same as the current one.', code: 'same' }
      : null;
async function saveAdminPassword(next) {
  const salt = crypto.randomBytes(16).toString('hex'),
    hash = hashAdminPassword(next, salt);
  await firebase()
    .db.collection('syncSecrets')
    .doc('admin')
    .set({ hash, salt, changedAt: FieldValue.serverTimestamp() });
  savedAdmin = { hash, salt };
  savedAdminAt = Date.now();
}
const sha256 = (value) => crypto.createHash('sha256').update(String(value)).digest('hex');
function signAdminToken(token) {
  return crypto.createHmac('sha256', adminSigningKey()).update(token).digest('hex');
}
function session(req) {
  const c = req.headers.cookie || '';
  const m = c.match(/(?:^|; )admin_session=([^;]+)/);
  if (!m || !adminConfigured()) return null;
  const [token, issued, signature] = m[1].split('.');
  if (!token || !issued || !signature) return null;
  if (!(Date.now() - Number(issued) < ADMIN_SESSION_MS)) return null;
  const expected = signAdminToken(`${token}.${issued}`);
  const a = Buffer.from(signature),
    b = Buffer.from(expected);
  return a.length === b.length && crypto.timingSafeEqual(a, b) ? token : null;
}
const secureCookie = () => (process.env.NODE_ENV === 'production' || process.env.K_SERVICE ? '; Secure' : '');
export async function adminAuthRoutes(req, res, url) {
  if (url.pathname.startsWith('/api/admin')) {
    if (req.method !== 'GET' && !sameOrigin(req))
      return json(res, 403, { error: 'Cross-site request blocked.' });
    if (req.method === 'POST' && url.pathname === '/api/admin/login') {
      await loadSavedAdmin();
      if (!adminConfigured())
        return json(res, 503, {
          error: 'Admin password is not configured. Set ADMIN_PASSWORD before starting the server.',
        });
      if (!visitorAllowed(req, adminLoginRate, 8, 15 * 60_000, 40))
        return json(res, 429, {
          error: 'Too many sign-in attempts. Wait 15 minutes and try again.',
        });
      const d = await body(req, 4000);
      if (!adminPasswordMatches(d.password || '')) return json(res, 401, { error: 'Incorrect password' });
      res.setHeader('Set-Cookie', adminCookie());
      return json(res, 200, { ok: true });
    }
    if (req.method === 'POST' && url.pathname === '/api/admin/logout') {
      res.setHeader(
        'Set-Cookie',
        `admin_session=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0${secureCookie()}`,
      );
      return json(res, 200, { ok: true });
    }
    // Forgot password: a one-time link (30 minutes) is emailed to the site owner. Only its hash is stored.
    if (req.method === 'POST' && url.pathname === '/api/admin/reset-request') {
      if (!firebaseConfigured() || !mailConfigured())
        return json(res, 503, {
          error: 'Site email is not connected, so a reset link cannot be sent.',
          code: 'mail-off',
        });
      if (!withinRate(adminResetRate, `ask:${clientIp(req)}`, 3) || !withinRate(adminResetRate, 'ask:all', 6))
        return json(res, 429, { error: 'Too many reset emails. Wait an hour and try again.' });
      const token = crypto.randomBytes(32).toString('hex');
      await firebase()
        .db.collection('syncSecrets')
        .doc('adminReset')
        .set({ hash: sha256(token), expires: Date.now() + 30 * 60_000 });
      await sendAuthEmail('adminReset', adminResetTo(), `${linkOrigin(req)}/admin#reset=${token}`);
      await audit(req, 'admin.password.reset-request');
      return json(res, 200, { ok: true, to: maskEmail(adminResetTo()) });
    }
    if (req.method === 'POST' && url.pathname === '/api/admin/reset') {
      if (!firebaseConfigured()) return json(res, 503, { error: 'Firebase is not configured.' });
      if (!visitorAllowed(req, adminResetRate, 10, 15 * 60_000, 40))
        return json(res, 429, { error: 'Too many attempts. Wait 15 minutes and try again.' });
      const d = await body(req, 4000),
        ref = firebase().db.collection('syncSecrets').doc('adminReset'),
        saved = (await ref.get()).data();
      const given = Buffer.from(sha256(d.token || ''), 'hex'),
        stored = Buffer.from(saved?.hash || '', 'hex');
      if (
        !saved ||
        saved.expires < Date.now() ||
        given.length !== stored.length ||
        !crypto.timingSafeEqual(given, stored)
      )
        return json(res, 400, { error: 'This reset link is used or expired.', code: 'bad-link' });
      await loadSavedAdmin(true);
      const next = String(d.next || ''),
        problem = adminPasswordProblem(next);
      if (problem) return json(res, 400, problem);
      await ref.delete();
      await saveAdminPassword(next);
      await audit(req, 'admin.password.reset');
      res.setHeader('Set-Cookie', adminCookie());
      return json(res, 200, { ok: true });
    }
    if (req.method === 'GET' && url.pathname === '/api/admin/session')
      return json(res, 200, { authenticated: Boolean(session(req)) });
    if (!session(req)) return json(res, 401, { error: 'Sign in required' });
    if (req.method === 'POST' && url.pathname === '/api/admin/password') {
      if (!firebaseConfigured())
        return json(res, 503, {
          error: 'Firebase must be configured before the password can be changed here.',
        });
      if (!visitorAllowed(req, adminPasswordRate, 6, 15 * 60_000, 40))
        return json(res, 429, { error: 'Too many attempts. Wait 15 minutes and try again.' });
      const d = await body(req, 4000);
      await loadSavedAdmin(true);
      if (!adminPasswordMatches(d.current || ''))
        return json(res, 403, { error: 'Current password is wrong', code: 'wrong-current' });
      const next = String(d.next || ''),
        problem = adminPasswordProblem(next);
      if (problem) return json(res, 400, problem);
      await saveAdminPassword(next);
      await audit(req, 'admin.password.change');
      // A fresh cookie signed with the new key keeps this device in; every other device is signed out.
      res.setHeader('Set-Cookie', adminCookie());
      return json(res, 200, { ok: true });
    }
  }
}

export { loadSavedAdmin, secureCookie, sha256 };
