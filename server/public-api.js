import { mailConfigured, sendAuthEmail } from '../mail.js';
import { slidesPublicModels } from './slides/admin.js';
import { kickSlideQueue } from './slides/queue.js';

import { readDB, readDriveCatalog } from './content.js';
import { siteFlags, sitePayload, siteSnapshots } from './site-payload.js';
import {
  authMailRate,
  body,
  boot,
  contactCheckRate,
  emailCheckRate,
  json,
  linkOrigin,
  live,
  sameOrigin,
  visitorAllowed,
  withinRate,
} from './core.js';
import { firebase, firebaseConfigured, firebaseWebConfig, verifiedFirebaseUser } from './firebase.js';
import { emailNotificationsEnabled } from './notify.js';

export async function publicRoutes(req, res, url) {
  if (req.method === 'GET' && url.pathname === '/api/firebase-config')
    return json(res, 200, {
      enabled: firebaseConfigured(),
      firebase: firebaseConfigured() ? firebaseWebConfig() : null,
      // Local testing only: set when the server itself runs against the Firebase Auth emulator.
      ...(process.env.FIREBASE_AUTH_EMULATOR_HOST
        ? { authEmulator: process.env.FIREBASE_AUTH_EMULATOR_HOST }
        : {}),
    });
  // Branded sign-in and password-reset emails. Firebase makes the one-time link; we send it from the site's
  // Gmail. When that mail account isn't set up, the browser falls back to Firebase's own email.
  // Links in emails lead back to whichever of our addresses the request came from.
  if (req.method === 'POST' && url.pathname === '/api/auth/send-link') {
    try {
      if (!firebaseConfigured() || !mailConfigured())
        return json(res, 503, { code: 'mail-off', error: 'Branded email is not configured.' });
      if (!sameOrigin(req)) return json(res, 403, { error: 'Cross-site request blocked.' });
      const d = await body(req, 12000),
        email = String(d.email || '')
          .trim()
          .toLowerCase(),
        kind = ['reset', 'verify'].includes(d.kind) ? d.kind : 'signin';
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))
        return json(res, 400, { error: 'اكتب بريد إلكتروني صحيح.' });
      if (!visitorAllowed(req, authMailRate, 10) || !withinRate(authMailRate, email, 5))
        return json(res, 429, { error: 'طلبات كتير في وقت قصير. استنى شوية وجرّب تاني.' });
      const origin = linkOrigin(req);
      const { auth } = firebase();
      let link;
      if (kind === 'verify') {
        // Only an existing, still unverified account gets a verification email; others get a silent ok so
        // the endpoint never reveals which addresses have accounts.
        let user;
        try {
          user = await auth.getUserByEmail(email);
        } catch (error) {
          if (error.code === 'auth/user-not-found') return json(res, 200, { ok: true });
          throw error;
        }
        if (user.emailVerified) return json(res, 200, { ok: true });
        link = await auth.generateEmailVerificationLink(email, { url: `${origin}/profile` });
      } else if (kind === 'reset') {
        try {
          await auth.getUserByEmail(email);
        } catch (error) {
          // Don't reveal whether an account exists.
          if (error.code === 'auth/user-not-found') return json(res, 200, { ok: true });
          throw error;
        }
        link = await auth.generatePasswordResetLink(email, { url: `${origin}/profile` });
      } else {
        const generated = new URL(
          await auth.generateSignInWithEmailLink(email, { url: `${origin}/profile`, handleCodeInApp: true }),
        );
        // Point the button straight at our site instead of Firebase's redirect page; the browser SDK only
        // needs these query parameters to finish the sign-in.
        const direct = new URL(`${origin}/profile`);
        for (const key of ['mode', 'oobCode', 'apiKey', 'lang']) {
          const value = generated.searchParams.get(key);
          if (value) direct.searchParams.set(key, value);
        }
        link = direct.toString();
      }
      await sendAuthEmail(kind, email, link);
      return json(res, 200, { ok: true });
    } catch (error) {
      console.error('Branded auth email failed:', error.code || '', error.message);
      return json(res, error.status || 502, {
        code: error.status ? undefined : 'mail-failed',
        error: error.status ? error.message : 'تعذر إرسال الإيميل دلوقتي.',
      });
    }
  }
  if (req.method === 'POST' && url.pathname === '/api/auth/check-email') {
    try {
      if (!firebaseConfigured()) return json(res, 503, { error: 'Email verification is unavailable.' });
      const d = await body(req, 12000),
        email = String(d.email || '')
          .trim()
          .toLowerCase();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))
        return json(res, 400, { error: 'Enter a valid email address.' });
      if (!visitorAllowed(req, emailCheckRate, 15))
        return json(res, 429, {
          error: 'Too many checks. Please wait before trying again.',
        });
      try {
        await firebase().auth.getUserByEmail(email);
        return json(res, 200, { exists: true });
      } catch (error) {
        if (error.code === 'auth/user-not-found') return json(res, 200, { exists: false });
        throw error;
      }
    } catch (error) {
      return json(res, error.status || 500, {
        error: error.status ? error.message : 'Could not check this email address.',
      });
    }
  }
  if (req.method === 'POST' && url.pathname === '/api/auth/check-contact') {
    try {
      if (!firebaseConfigured())
        return json(res, 503, {
          error: 'Contact verification is unavailable.',
        });
      const decoded = await verifiedFirebaseUser(req),
        d = await body(req, 12000),
        email = String(d.email || '')
          .trim()
          .toLowerCase(),
        phone = String(d.phone || '').trim();
      if (!visitorAllowed(req, contactCheckRate, 20))
        return json(res, 429, {
          error: 'Too many checks. Please wait before trying again.',
        });
      if (email) {
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))
          return json(res, 400, { error: 'Enter a valid email address.' });
        try {
          const found = await firebase().auth.getUserByEmail(email);
          if (found.uid !== decoded.uid)
            return json(res, 409, {
              error: 'This email is already linked to another account.',
            });
          return json(res, 200, { ok: true, available: true });
        } catch (error) {
          if (error.code === 'auth/user-not-found') return json(res, 200, { ok: true, available: true });
          throw error;
        }
      }
      if (!/^\+[1-9]\d{7,14}$/.test(phone))
        return json(res, 400, {
          error: 'Enter a valid international phone number.',
        });
      try {
        const found = await firebase().auth.getUserByPhoneNumber(phone);
        if (found.uid !== decoded.uid)
          return json(res, 409, {
            error: 'This phone number is already linked to another account.',
          });
        return json(res, 200, { ok: true, available: true });
      } catch (error) {
        if (error.code === 'auth/user-not-found') return json(res, 200, { ok: true, available: true });
        throw error;
      }
    } catch (error) {
      return json(res, error.status || 401, {
        error: error.status ? error.message : 'Could not check this contact value.',
      });
    }
  }
  // For uptime checks and scripts/verify-release.mjs: says the server is up, and nothing private.
  if (req.method === 'GET' && url.pathname === '/api/health')
    return json(res, 200, {
      ok: true,
      firebase: firebaseConfigured(),
      upSince: new Date(boot).toISOString(),
    });
  if (req.method === 'GET' && url.pathname === '/api/live') {
    const uid = String(url.searchParams.get('u') || '').slice(0, 128);
    return json(res, 200, {
      site: live.site,
      sync: live.sync,
      threads: live.threads,
      user: (uid && live.users.get(uid)) || boot,
    });
  }
  if (req.method === 'GET' && url.pathname === '/api/site') {
    if (firebaseConfigured()) kickSlideQueue(firebase().db);
    const db = await readDB();
    const driveFiles = await readDriveCatalog(db.lectures);
    const accounts = firebaseConfigured();
    if (url.searchParams.has('light')) return json(res, 200, siteSnapshots(db, driveFiles, accounts).light);
    return json(res, 200, {
      ...sitePayload(db, driveFiles),
      ...siteFlags(accounts),
      emailNotificationsEnabled: emailNotificationsEnabled(),
      contentStoragePersistent: firebaseConfigured(),
    });
  }
  if (req.method === 'GET' && url.pathname === '/api/slides-models')
    return json(res, 200, { models: firebaseConfigured() ? await slidesPublicModels(firebase().db) : [] });
}
