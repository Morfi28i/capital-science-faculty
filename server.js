import http from 'node:http';
import { readFile, writeFile, mkdir, stat } from 'node:fs/promises';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { gzipSync } from 'node:zlib';
import { applicationDefault, cert, getApps, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { FieldValue, getFirestore } from 'firebase-admin/firestore';
import {
  gmailMode,
  mailConfigured,
  sendAuthEmail,
  sendMessageNotice,
  sendProfileNotice,
  useSavedGmail,
} from './mail.js';
import {
  checkSlideRoutes,
  handleStudentSlides,
  kickSlideQueue,
  runSlideQueue,
  saveSlidesConfig,
  slidesAdminStatus,
  slidesPublicModels,
} from './slides-agent.js';

const root = process.cwd(),
  dbPath = path.join(root, 'data/site.json'),
  driveCatalogPath = path.join(root, 'data/drive-catalog.json');
const authMailRate = new Map(),
  emailCheckRate = new Map(),
  contactCheckRate = new Map(),
  adminLoginRate = new Map();
// Rate-limit buckets live in memory; prune expired entries so they cannot grow without bound.
setInterval(() => {
  const now = Date.now();
  for (const bucket of [authMailRate, emailCheckRate, contactCheckRate, adminLoginRate])
    for (const [key, times] of bucket) {
      const recent = times.filter((time) => now - time < 60 * 60_000);
      if (recent.length) bucket.set(key, recent);
      else bucket.delete(key);
    }
}, 10 * 60_000).unref();
// Vercel's file system is read-only; uploads there go to Firestore instead, so a failed mkdir is fine.
await mkdir(path.join(root, 'uploads'), { recursive: true }).catch(() => {});
await mkdir(path.join(root, 'public', 'uploads'), { recursive: true }).catch(() => {});
const mime = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.ico': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.pdf': 'application/pdf',
  '.webmanifest': 'application/manifest+json',
};
const securityHeaders = {
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'X-Frame-Options': 'DENY',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
};
const json = (res, code, obj) => {
  const text = JSON.stringify(obj),
    headers = {
      ...securityHeaders,
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
    };
  // /api/site carries the whole Drive catalog (over 1 MB); gzip shrinks it about tenfold, so pages
  // that wait for it before drawing open much sooner.
  if (text.length > 2048 && /\bgzip\b/.test(res.req?.headers['accept-encoding'] || '')) {
    res.writeHead(code, { ...headers, 'Content-Encoding': 'gzip', Vary: 'Accept-Encoding' });
    return res.end(gzipSync(text));
  }
  res.writeHead(code, headers);
  res.end(text);
};
// Live updates: pages poll /api/live every few seconds. It only returns these change counters (no
// database reads); a page fetches the real data again only when a counter it cares about moved.
// They start at the boot time, so a restart (for example a new deploy) also tells pages to refresh.
const boot = Date.now();
const live = { site: boot, sync: boot, threads: boot, users: new Map() };
const bump = (key, uid) => {
  live[key] = Date.now();
  if (uid) {
    live.users.set(uid, Date.now());
    // Keep the per-user map from growing without bound on a long-running server.
    if (live.users.size > 5000) live.users.delete(live.users.keys().next().value);
  }
};
const httpError = (status, message) => Object.assign(new Error(message), { status });
async function body(req, limit = 2_000_000) {
  let b = [];
  let n = 0;
  for await (const c of req) {
    n += c.length;
    if (n > limit) throw Error('Request too large');
    b.push(c);
  }
  try {
    const parsed = JSON.parse(Buffer.concat(b).toString() || '{}');
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error();
    return parsed;
  } catch {
    throw httpError(400, 'Request body must be a JSON object.');
  }
}
const clientIp = (req) =>
  String(req.headers['x-forwarded-for'] || req.socket.remoteAddress || '')
    .split(',')[0]
    .trim();
// Allow a request only when its rolling one-hour window still has room.
function withinRate(bucket, key, max, windowMs = 60 * 60_000) {
  const now = Date.now(),
    times = (bucket.get(key) || []).filter((time) => now - time < windowMs);
  if (times.length >= max) return false;
  times.push(now);
  bucket.set(key, times);
  return true;
}
// The Vercel copy of the site forwards its /api requests here, so its address counts as this site too.
const trustedOrigins = new Set([
  'capital-science-faculty.vercel.app',
  'capital-science-faculty.onrender.com',
]);
// Browsers send Origin on cross-site POST/PUT/DELETE. Rejecting a foreign Origin blocks CSRF
// even if a SameSite cookie is relaxed by an older browser.
function sameOrigin(req) {
  const origin = req.headers.origin;
  if (!origin) return true;
  try {
    const host = new URL(origin).host;
    return host === req.headers.host || trustedOrigins.has(host);
  } catch {
    return false;
  }
}
// Stricter variant for new state-changing endpoints: the Origin header must be present and match the host.
// Two-way messages live in users/{uid}/messages. Each user doc keeps a small `thread` summary
// (last message time, preview, unread count for the team) so the dashboard can list conversations.
const messageBursts = new Map();
function messageAllowed(uid) {
  const now = Date.now(),
    recent = (messageBursts.get(uid) || []).filter((at) => now - at < 10 * 60_000);
  if (recent.length >= 8) return false;
  recent.push(now);
  messageBursts.set(uid, recent);
  return true;
}
function threadUpdate(sender, text) {
  return {
    thread: {
      lastAt: FieldValue.serverTimestamp(),
      preview: String(text).replace(/\s+/g, ' ').slice(0, 140),
      lastSender: sender,
      ...(sender === 'user' ? { adminUnread: FieldValue.increment(1) } : {}),
    },
  };
}
function senderOf(message) {
  return message.sender === 'user' ? 'user' : 'admin';
}

function strictSameOrigin(req) {
  try {
    if (!req.headers.origin) return false;
    const host = new URL(req.headers.origin).host;
    return host === req.headers.host || trustedOrigins.has(host);
  } catch {
    return false;
  }
}

// ---------- Drive sync (GitHub Actions workflow ⇄ site) ----------
const SYNC_WORKFLOW = 'drive-sync.yml';
const SYNC_SCHEDULE_HOURS_UTC = [3, 11, 19];
const SYNC_SCHEDULE_MINUTE = 7;
const SYNC_RUNS_KEPT = 100;
const SYNC_LIST_LIMIT = 25;
const syncBuckets = ['added', 'removed', 'renamed', 'moved', 'changed'];
const digest = (value) => crypto.createHash('sha256').update(String(value)).digest();
// Bearer-token check for the workflow's calls; compares fixed-length digests in constant time.
const syncRepo = () =>
  /^[\w.-]+\/[\w.-]+$/.test(process.env.GITHUB_REPO || '')
    ? process.env.GITHUB_REPO
    : 'Morfi28i/capital-science-faculty';
// GitHub Actions can mint a signed OIDC token for each run. Verifying it against GitHub's public keys
// proves the call comes from this repository's drive-sync workflow on main, with no shared secret.
const GITHUB_OIDC_ISSUER = 'https://token.actions.githubusercontent.com';
const SYNC_OIDC_AUDIENCE = 'capital-science-faculty-sync';
let githubKeys = { at: 0, keys: [] };
async function githubJwks(force = false) {
  if (!force && githubKeys.keys.length && Date.now() - githubKeys.at < 60 * 60_000) return githubKeys.keys;
  const response = await fetch(`${GITHUB_OIDC_ISSUER}/.well-known/jwks`, {
    signal: AbortSignal.timeout(8000),
  });
  if (!response.ok) throw new Error(`GitHub JWKS returned HTTP ${response.status}`);
  githubKeys = { at: Date.now(), keys: (await response.json()).keys || [] };
  return githubKeys.keys;
}
async function githubOidcValid(token) {
  const parts = token.split('.');
  if (parts.length !== 3) return false;
  let header, claims;
  try {
    header = JSON.parse(Buffer.from(parts[0], 'base64url').toString('utf8'));
    claims = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8'));
  } catch {
    return false;
  }
  if (header.alg !== 'RS256' || !header.kid) return false;
  let jwk = (await githubJwks()).find((key) => key.kid === header.kid);
  if (!jwk) jwk = (await githubJwks(true)).find((key) => key.kid === header.kid);
  if (!jwk) return false;
  const signed = crypto.verify(
    'RSA-SHA256',
    Buffer.from(`${parts[0]}.${parts[1]}`),
    crypto.createPublicKey({ key: jwk, format: 'jwk' }),
    Buffer.from(parts[2], 'base64url'),
  );
  const now = Math.floor(Date.now() / 1000),
    repo = syncRepo(),
    audiences = Array.isArray(claims.aud) ? claims.aud : [claims.aud];
  return (
    signed &&
    claims.iss === GITHUB_OIDC_ISSUER &&
    audiences.includes(SYNC_OIDC_AUDIENCE) &&
    claims.repository === repo &&
    claims.ref === 'refs/heads/main' &&
    String(claims.workflow_ref || '').startsWith(`${repo}/.github/workflows/${SYNC_WORKFLOW}@`) &&
    Number(claims.exp) > now - 30 &&
    Number(claims.nbf || 0) <= now + 30
  );
}
// The workflow proves itself with a GitHub OIDC token; SYNC_REPORT_TOKEN remains an optional alternative.
async function syncCallerValid(req) {
  const given = String(req.headers.authorization || '').replace(/^Bearer\s+/i, '');
  if (!given) return false;
  const expected = process.env.SYNC_REPORT_TOKEN;
  if (expected && crypto.timingSafeEqual(digest(given), digest(expected))) return true;
  try {
    return await githubOidcValid(given);
  } catch (error) {
    console.error('GitHub OIDC check failed:', error.message);
    return false;
  }
}
const text = (value, max) => (typeof value === 'string' ? value.slice(0, max) : '');
const int = (value, max = 1_000_000) => (Number.isInteger(value) && value >= 0 && value <= max ? value : 0);
const isoText = (value) =>
  typeof value === 'string' && !Number.isNaN(Date.parse(value)) ? value.slice(0, 40) : null;
function syncItem(item) {
  if (!item || typeof item !== 'object') return null;
  const clean = {
    id: text(item.id, 80),
    title: text(item.title, 200),
    type: item.type === 'folder' ? 'folder' : 'file',
    note: text(item.note, 300),
  };
  if (typeof item.from === 'string') clean.from = text(item.from, 200);
  if (typeof item.fromNote === 'string') clean.fromNote = text(item.fromNote, 300);
  return clean.id ? clean : null;
}
// Validate and bound a report posted by the workflow. Returns null when the shape is wrong.
function cleanSyncReport(raw) {
  if (!raw || typeof raw !== 'object' || raw.schemaVersion !== 1) return null;
  const status = ['paused', 'skipped', 'success', 'failure'].includes(raw.status) ? raw.status : null;
  const mode = ['dry-run', 'write'].includes(raw.mode) ? raw.mode : null;
  const runId = text(raw.runId, 80).replace(/[^A-Za-z0-9_-]/g, '-');
  if (!status || !mode || !runId) return null;
  const years = {};
  for (const [category, year] of Object.entries(
    raw.years && typeof raw.years === 'object' ? raw.years : {},
  ).slice(0, 6)) {
    if (!/^\d{4}\/\d{4}$/.test(category) || !year || typeof year !== 'object') continue;
    const counts = {};
    for (const name of syncBuckets) counts[name] = int(year.counts?.[name]);
    const clean = { before: int(year.before), after: int(year.after), counts };
    for (const name of syncBuckets)
      clean[name] = (Array.isArray(year[name]) ? year[name] : [])
        .slice(0, SYNC_LIST_LIMIT)
        .map(syncItem)
        .filter(Boolean);
    clean.stale = (Array.isArray(year.stale) ? year.stale : []).slice(0, SYNC_LIST_LIMIT).map((s) => ({
      id: text(s?.id, 80),
      note: text(s?.note, 300),
      reason: text(s?.reason, 200),
      kept: int(s?.kept),
    }));
    clean.problems = (Array.isArray(year.problems) ? year.problems : [])
      .slice(0, SYNC_LIST_LIMIT)
      .map((p) => text(p, 300));
    years[category] = clean;
  }
  const totals = {};
  for (const name of [...syncBuckets, 'stale']) totals[name] = int(raw.totals?.[name]);
  return {
    runId,
    runUrl:
      typeof raw.runUrl === 'string' && raw.runUrl.startsWith('https://github.com/')
        ? text(raw.runUrl, 200)
        : null,
    trigger: text(raw.trigger, 40) || 'unknown',
    status,
    mode,
    startedAt: isoText(raw.startedAt),
    finishedAt: isoText(raw.finishedAt),
    durationSec: int(raw.durationSec, 86_400),
    ok: raw.ok === true,
    changed: raw.changed === true,
    wrote: raw.wrote === true,
    commit: typeof raw.commit === 'string' && /^[0-9a-f]{7,40}$/.test(raw.commit) ? raw.commit : null,
    rows: { before: int(raw.rows?.before), after: int(raw.rows?.after) },
    totals,
    gates: (Array.isArray(raw.gates) ? raw.gates : []).slice(0, 20).map((g) => ({
      code: text(g?.code, 40).replace(/[^a-z_]/g, ''),
      message: text(g?.message, 300),
      details: (Array.isArray(g?.details) ? g.details : []).slice(0, 10).map((d) => text(String(d), 200)),
    })),
    years,
  };
}
// Summary of a run without the per-item lists, for the history table and syncState/latest.
const syncRunSummary = (run) => {
  const { years, ...rest } = run;
  return { ...rest, gateCodes: run.gates.map((g) => g.code) };
};
function nextSyncRun(now = new Date()) {
  for (let day = 0; day < 2; day++)
    for (const hour of SYNC_SCHEDULE_HOURS_UTC) {
      const at = new Date(
        Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + day, hour, SYNC_SCHEDULE_MINUTE),
      );
      if (at > now) return at.toISOString();
    }
  return null;
}
const firestoreTime = (value) => (value?.toDate ? value.toDate().toISOString() : value || null);
// A full sync runs once the last one is SYNC_INTERVAL_HOURS old. The site starts it itself (autoSync below);
// the workflow's own 15-minute check does the same as a backup, since GitHub often drops scheduled runs.
const SYNC_INTERVAL_HOURS = 2;
function syncDueAt(lastSyncAt, now = new Date()) {
  const last = Date.parse(lastSyncAt || '');
  if (Number.isNaN(last)) return now.toISOString();
  const due = new Date(last + SYNC_INTERVAL_HOURS * 60 * 60_000);
  return (due > now ? due : now).toISOString();
}
// Without a GitHub token, a dashboard "run" is queued in Firestore and picked up by the workflow's
// next quarter-hour check.
function nextSyncCheck(now = new Date()) {
  const at = new Date(now);
  at.setUTCSeconds(0, 0);
  at.setUTCMinutes(Math.floor(at.getUTCMinutes() / 15) * 15 + 15);
  return at.toISOString();
}
const publicRunRequest = (request) =>
  request
    ? {
        dryRun: request.dryRun !== false,
        allowRemovals: request.allowRemovals === true,
        requestedAt: firestoreTime(request.requestedAt),
      }
    : null;
// The GitHub token for the dashboard's Run buttons: GITHUB_DISPATCH_TOKEN in the environment, or one the
// admin pasted into the dashboard (Firestore syncSecrets/github, server-only, never sent back to a browser).
let dashboardToken = { at: 0, value: null };
async function dispatchToken() {
  if (process.env.GITHUB_DISPATCH_TOKEN) return { token: process.env.GITHUB_DISPATCH_TOKEN, source: 'env' };
  if (!firebaseConfigured()) return { token: null, source: null };
  if (Date.now() - dashboardToken.at > 5 * 60_000) {
    const doc = await firebase().db.collection('syncSecrets').doc('github').get();
    dashboardToken = { at: Date.now(), value: doc.exists ? doc.data() : null };
  }
  const saved = dashboardToken.value;
  if (saved?.expired) return { token: null, source: null, expired: true, last4: saved.last4 };
  return saved?.token
    ? { token: saved.token, source: 'dashboard', last4: saved.last4 }
    : { token: null, source: null };
}
// The Gmail API connection made with the dashboard's "Connect Gmail" button (Firestore syncSecrets/gmail,
// server-only). Render's free plan blocks SMTP, so this is how the site's own Gmail sends email there.
const GMAIL_SCOPES = 'openid email https://www.googleapis.com/auth/gmail.send';
const gmailRedirect = () => `${NEW_SITE}/api/gmail/callback`;
const gmailStates = new Map();
let savedGmailAt = 0;
async function loadSavedGmail(force = false) {
  if (!firebaseConfigured() || (!force && Date.now() - savedGmailAt < 5 * 60_000)) return;
  savedGmailAt = Date.now();
  try {
    const doc = await firebase().db.collection('syncSecrets').doc('gmail').get();
    useSavedGmail(doc.exists ? doc.data() : null);
  } catch (error) {
    console.error('Reading the saved Gmail connection failed:', error.message);
  }
}
function gmailAuthUrl(clientId, account) {
  const state = crypto.randomBytes(24).toString('hex');
  for (const [key, expires] of gmailStates) if (expires < Date.now()) gmailStates.delete(key);
  gmailStates.set(state, Date.now() + 15 * 60_000);
  const auth = new URL('https://accounts.google.com/o/oauth2/v2/auth');
  auth.search = new URLSearchParams({
    client_id: clientId,
    redirect_uri: gmailRedirect(),
    response_type: 'code',
    scope: GMAIL_SCOPES,
    access_type: 'offline',
    prompt: 'consent',
    state,
    ...(account ? { login_hint: account } : {}),
  });
  return auth.toString();
}
// GitHub answered 401: the saved token expired or was revoked. Drop it, so runs go back to the queue and the
// dashboard asks for a new one instead of claiming to be connected.
async function dropDeadToken(dispatch) {
  if (dispatch.source !== 'dashboard') return;
  const ref = firebase().db.collection('syncSecrets').doc('github');
  // A new token may have been saved in the meantime; leave that one alone.
  await firebase().db.runTransaction(async (tx) => {
    const doc = await tx.get(ref);
    if (doc.exists && doc.get('token') === dispatch.token)
      tx.set(ref, { expired: true, last4: dispatch.last4 || null, expiredAt: FieldValue.serverTimestamp() });
  });
  dashboardToken = { at: 0, value: null };
  bump('sync');
}
// Starts the Drive sync workflow on GitHub and records the start, so the dashboard shows it running until
// the report arrives. Returns GitHub's HTTP status (204 means started).
async function dispatchSync(token, { dryRun = false, allowRemovals = false } = {}) {
  const response = await fetch(
    `https://api.github.com/repos/${syncRepo()}/actions/workflows/${SYNC_WORKFLOW}/dispatches`,
    {
      method: 'POST',
      headers: githubHeaders(token),
      body: JSON.stringify({
        ref: 'main',
        inputs: { dry_run: String(dryRun), allow_removals: String(allowRemovals), allow_large: 'false' },
      }),
      signal: AbortSignal.timeout(15000),
    },
  );
  if (response.status === 204 && firebaseConfigured()) {
    await firebase()
      .db.collection('syncState')
      .doc('latest')
      .set({ runStartedAt: FieldValue.serverTimestamp() }, { merge: true });
    bump('sync');
  }
  return response.status;
}
// GitHub's scheduler drops many of the workflow's quarter-hour checks, which left new Drive files off the
// site for hours. While the site is awake it checks every 10 minutes and starts the sync itself once the
// last one is SYNC_INTERVAL_HOURS old, unless the dashboard paused syncing or a run is already going.
async function autoSync() {
  try {
    if (!firebaseConfigured()) return;
    const dispatch = await dispatchToken();
    if (!dispatch.token) return;
    const state = await firebase().db.collection('syncState').doc('latest').get();
    const data = state.exists ? state.data() : {};
    if (data.paused === true) return;
    const last = Date.parse(firestoreTime(data.lastSyncAt) || '') || 0,
      started = Date.parse(firestoreTime(data.runStartedAt) || '') || 0;
    if (started > last && Date.now() - started < 60 * 60_000) return;
    if (Date.now() - last < SYNC_INTERVAL_HOURS * 60 * 60_000) return;
    const status = await dispatchSync(dispatch.token);
    if (status === 401) await dropDeadToken(dispatch);
    console.log(`Automatic Drive sync ${status === 204 ? 'started' : `refused by GitHub (HTTP ${status})`}.`);
  } catch (error) {
    console.error('Automatic Drive sync check failed:', error.message);
  }
}
const githubHeaders = (token) => ({
  Authorization: `Bearer ${token}`,
  Accept: 'application/vnd.github+json',
  'X-GitHub-Api-Version': '2022-11-28',
  'User-Agent': 'capital-science-faculty',
  'Content-Type': 'application/json',
});
// Record dashboard actions that change sync behaviour. Never blocks the action itself.
async function audit(req, action, detail = {}) {
  try {
    await firebase()
      .db.collection('audit')
      .add({
        action,
        ip: clientIp(req),
        at: FieldValue.serverTimestamp(),
        ...detail,
      });
  } catch (error) {
    console.error('Audit log write failed:', error.message);
  }
}

const readLocalDB = async () => JSON.parse(await readFile(dbPath, 'utf8'));
const siteContentRef = () => firebase().db.collection('site').doc('content');
async function readDB() {
  if (!firebaseConfigured()) return readLocalDB();
  const ref = siteContentRef(),
    snapshot = await ref.get();
  if (snapshot.exists) return snapshot.data();
  // Seed Firestore once from the checked-in catalog. Transactions prevent two
  // cold starts from overwriting an edit made during the first request.
  const initial = await readLocalDB();
  return firebase().db.runTransaction(async (tx) => {
    const current = await tx.get(ref);
    if (current.exists) return current.data();
    tx.set(ref, initial);
    return initial;
  });
}
async function saveDB(d) {
  if (firebaseConfigured()) {
    await siteContentRef().set(d);
    return;
  }
  await writeFile(dbPath, JSON.stringify(d, null, 2));
}
const emailNotificationsEnabled = () => Boolean(process.env.RESEND_API_KEY) || mailConfigured();
// The generated config only changes at build time, so read it once instead of on every request.
let generatedWebConfig;
function firebaseWebConfig() {
  if (generatedWebConfig === undefined) {
    try {
      generatedWebConfig = JSON.parse(
        readFileSync(path.join(root, 'public', 'firebase-config.json'), 'utf8'),
      );
    } catch {
      generatedWebConfig = {};
    }
  }
  const generated = generatedWebConfig;
  let appHosting = {};
  try {
    appHosting = JSON.parse(process.env.FIREBASE_WEBAPP_CONFIG || '{}');
  } catch {}
  const project = { ...generated, ...appHosting };
  return {
    apiKey: project.apiKey || process.env.FIREBASE_API_KEY,
    authDomain: project.authDomain || process.env.FIREBASE_AUTH_DOMAIN,
    projectId: project.projectId || process.env.FIREBASE_PROJECT_ID,
    appId: project.appId || process.env.FIREBASE_APP_ID,
    messagingSenderId: project.messagingSenderId || process.env.FIREBASE_MESSAGING_SENDER_ID,
  };
}
const firebaseServiceAccountFile = () =>
  process.env.FIREBASE_SERVICE_ACCOUNT_FILE || '/etc/secrets/firebase-service-account.json';
const firebaseCredentialsAvailable = () =>
  Boolean(process.env.FIREBASE_SERVICE_ACCOUNT_JSON) ||
  existsSync(firebaseServiceAccountFile()) ||
  Boolean(process.env.FIREBASE_CONFIG) ||
  Boolean(process.env.K_SERVICE);
const firebaseConfigured = () =>
  Object.values(firebaseWebConfig()).every(Boolean) && firebaseCredentialsAvailable();
function firebase() {
  if (!firebaseConfigured()) throw new Error('Firebase is not fully configured.');
  let app = getApps()[0];
  if (!app) {
    let projectId = process.env.FIREBASE_PROJECT_ID || '';
    try {
      projectId = projectId || JSON.parse(process.env.FIREBASE_CONFIG || '{}').projectId || '';
    } catch {}
    if (process.env.FIREBASE_SERVICE_ACCOUNT_JSON || existsSync(firebaseServiceAccountFile())) {
      let serviceAccount;
      try {
        serviceAccount = process.env.FIREBASE_SERVICE_ACCOUNT_JSON
          ? JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT_JSON)
          : JSON.parse(readFileSync(firebaseServiceAccountFile(), 'utf8'));
      } catch {
        throw new Error('Firebase Admin service-account secret must contain valid JSON.');
      }
      app = initializeApp({
        credential: cert(serviceAccount),
        projectId: projectId || serviceAccount.project_id,
      });
    } else
      app = initializeApp({
        credential: applicationDefault(),
        ...(projectId ? { projectId } : {}),
      });
  }
  return { auth: getAuth(app), db: getFirestore(app) };
}
async function verifiedFirebaseUser(req) {
  const token = String(req.headers.authorization || '').replace(/^Bearer\s+/i, '');
  if (!token) throw Object.assign(new Error('Sign in to continue.'), { status: 401 });
  const { auth } = firebase();
  return auth.verifyIdToken(token, true);
}
const escapeHtml = (value) =>
  String(value ?? '').replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
  );
const PROFILE_NOTICE_TO = 'essamsidek123@gmail.com';
// An uploaded profile photo (a data: URL) as an email attachment; ready-made portraits return null.
function photoFrom(picture) {
  const match = String(picture || '').match(/^data:image\/(png|jpeg|webp);base64,([A-Za-z0-9+/=]+)$/);
  if (!match) return null;
  const ext = match[1] === 'jpeg' ? 'jpg' : match[1];
  return { filename: `student-profile.${ext}`, content: match[2], type: `image/${match[1]}` };
}
async function sendRegistrationEmail(profile, isUpdate = false, photoAttachment = null, changedFields = []) {
  // The site's Gmail sends the branded notice; Resend stays as the older fallback.
  if (mailConfigured())
    return sendProfileNotice(PROFILE_NOTICE_TO, profile, {
      isUpdate,
      changed: changedFields,
      photo: photoAttachment,
    });
  const isDataPicture = String(profile.picture || '').startsWith('data:image/');
  const picture = isDataPicture
    ? ''
    : escapeHtml(
        String(profile.picture || '').startsWith('/avatars/')
          ? new URL(
              profile.picture,
              process.env.PUBLIC_URL || 'https://capital-science-faculty.onrender.com',
            ).toString()
          : profile.picture,
      );
  const pictureDescription = isDataPicture ? 'Attached to this email' : profile.picture || 'Not supplied';
  const response = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${process.env.RESEND_API_KEY}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      from: process.env.RESEND_FROM || 'onboarding@resend.dev',
      to: [PROFILE_NOTICE_TO],
      subject: isUpdate
        ? 'Capital Science Faculty profile updated'
        : 'New Capital Science Faculty registration',
      text: `${isUpdate ? 'Profile update' : 'New registration'}\nAccount ID: ${profile.id}\nFirst name: ${profile.firstName || ''}\nFather's name: ${profile.fatherName || ''}\nFamily name: ${profile.lastName || ''}\nFull name: ${profile.name}\nEmail: ${profile.email || 'Not supplied'}\nPhone: ${profile.phone || 'Not supplied'}\nGender: ${profile.gender}\nPicture: ${pictureDescription}${isUpdate ? `\nChanged values: ${changedFields.join(', ') || 'None'}` : ''}`,
      html: `<div style="font-family:Arial,sans-serif;max-width:560px;margin:auto;padding:24px;color:#24362c"><h2>${isUpdate ? 'Student profile updated' : 'New student registration'}</h2>${isUpdate ? `<p><b>Changed values:</b> ${escapeHtml(changedFields.join(', ') || 'None')}</p>` : ''}<p><b>Account ID:</b> ${escapeHtml(profile.id)}</p><p><b>First name:</b> ${escapeHtml(profile.firstName || '')}</p><p><b>Father’s name:</b> ${escapeHtml(profile.fatherName || '')}</p><p><b>Family name:</b> ${escapeHtml(profile.lastName || '')}</p><p><b>Full name:</b> ${escapeHtml(profile.name)}</p><p><b>Email:</b> ${escapeHtml(profile.email || 'Not supplied')}</p><p><b>Phone:</b> ${escapeHtml(profile.phone || 'Not supplied')}</p><p><b>Gender:</b> ${escapeHtml(profile.gender)}</p><p><b>Profile picture:</b> ${isDataPicture ? 'Attached to this email' : picture ? `<a href="${picture}">View portrait</a>` : 'Not supplied'}</p></div>`,
      ...(photoAttachment
        ? { attachments: [{ filename: photoAttachment.filename, content: photoAttachment.content }] }
        : {}),
    }),
    signal: AbortSignal.timeout(8000),
  });
  if (!response.ok) {
    const result = await response.json().catch(() => ({}));
    throw new Error(
      `Email provider returned HTTP ${response.status}${result.message ? `: ${result.message}` : ''}`,
    );
  }
  return response.json();
}
async function sendManagedEmail(to, subject, message) {
  // The site's Gmail sends a branded notice with the message; Resend stays as the older fallback.
  if (mailConfigured())
    return sendAuthEmail('message', to, `${NEW_SITE}/profile`, {
      subject: subject.slice(0, 180),
      message: message.slice(0, 10000),
    });
  const response = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${process.env.RESEND_API_KEY}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      from: process.env.RESEND_FROM || 'onboarding@resend.dev',
      to: [to],
      subject: subject.slice(0, 180),
      text: message.slice(0, 10000),
      html: `<div style="font-family:Arial,sans-serif;white-space:pre-wrap">${escapeHtml(message.slice(0, 10000))}</div>`,
    }),
    signal: AbortSignal.timeout(10000),
  });
  if (!response.ok) throw new Error(`Email provider returned HTTP ${response.status}`);
  return response.json();
}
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
const contentFields = [
  'title',
  'titleAr',
  'titleEn',
  'url',
  'category',
  'categoryEn',
  'note',
  'noteEn',
  'kind',
];
// Store only known content fields so a dashboard edit cannot smuggle arbitrary data into the site JSON.
function cleanContentItem(item, existing = {}) {
  const clean = { ...existing };
  for (const key of contentFields) {
    if (!(key in item)) continue;
    const value = String(item[key] ?? '').trim();
    if (value) clean[key] = value.slice(0, key === 'url' ? 2000 : key.startsWith('note') ? 600 : 180);
    else delete clean[key];
  }
  if (!['whatsapp', 'facebook', 'telegram', 'drive', 'link'].includes(clean.kind)) clean.kind = 'link';
  return clean;
}
function safeUrl(u) {
  try {
    const x = new URL(u);
    return ['https:', 'http:'].includes(x.protocol);
  } catch {
    return false;
  }
}
async function api(req, res, url) {
  await loadSavedGmail();
  await loadSavedAdmin();
  if (req.method === 'GET' && url.pathname === '/api/gmail/callback') {
    // Google sends the admin back here after "Connect Gmail". The one-time state proves the request started
    // from the dashboard, since the admin cookie isn't sent on this cross-site redirect.
    const back = (result) => {
      res.writeHead(302, { Location: `${NEW_SITE}/admin#gmail=${result}`, 'Cache-Control': 'no-store' });
      res.end();
    };
    const state = url.searchParams.get('state') || '',
      code = url.searchParams.get('code');
    if (!(gmailStates.get(state) > Date.now())) return back('expired');
    gmailStates.delete(state);
    if (!code) return back(url.searchParams.get('error') === 'access_denied' ? 'denied' : 'failed');
    try {
      const ref = firebase().db.collection('syncSecrets').doc('gmail'),
        saved = (await ref.get()).data() || {};
      const response = await fetch('https://oauth2.googleapis.com/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          code,
          client_id: saved.clientId,
          client_secret: saved.clientSecret,
          redirect_uri: gmailRedirect(),
          grant_type: 'authorization_code',
        }),
        signal: AbortSignal.timeout(15000),
      });
      const tokens = await response.json().catch(() => ({}));
      if (!response.ok || !tokens.refresh_token) {
        console.error('Gmail connect failed:', tokens.error || response.status);
        return back('failed');
      }
      if (!String(tokens.scope || '').includes('gmail.send')) return back('scope');
      // The id_token comes straight from Google's token endpoint over TLS, so its email can be read as is.
      const payload = String(tokens.id_token || '').split('.')[1],
        claims = payload ? JSON.parse(Buffer.from(payload, 'base64url').toString()) : {};
      await ref.set(
        {
          refreshToken: tokens.refresh_token,
          account: String(claims.email || '').toLowerCase(),
          connectedAt: FieldValue.serverTimestamp(),
        },
        { merge: true },
      );
      await loadSavedGmail(true);
      await audit(req, 'gmail.connect');
      return back('connected');
    } catch (error) {
      console.error('Gmail connect failed:', error.message);
      return back('failed');
    }
  }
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
  const linkOrigin = () => {
    try {
      const from = new URL(req.headers.origin || '');
      if (from.host === req.headers.host || trustedOrigins.has(from.host) || from.hostname === 'localhost')
        return from.origin;
    } catch {}
    return NEW_SITE;
  };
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
      if (!withinRate(authMailRate, clientIp(req), 10) || !withinRate(authMailRate, email, 5))
        return json(res, 429, { error: 'طلبات كتير في وقت قصير. استنى شوية وجرّب تاني.' });
      const origin = linkOrigin();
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
          .toLowerCase(),
        ip = String(req.headers['x-forwarded-for'] || req.socket.remoteAddress || '')
          .split(',')[0]
          .trim(),
        now = Date.now(),
        checks = (emailCheckRate.get(ip) || []).filter((time) => now - time < 60 * 60_000);
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))
        return json(res, 400, { error: 'Enter a valid email address.' });
      if (checks.length >= 15)
        return json(res, 429, {
          error: 'Too many checks. Please wait before trying again.',
        });
      checks.push(now);
      emailCheckRate.set(ip, checks);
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
        phone = String(d.phone || '').trim(),
        ip = String(req.headers['x-forwarded-for'] || req.socket.remoteAddress || '')
          .split(',')[0]
          .trim(),
        now = Date.now(),
        times = (contactCheckRate.get(ip) || []).filter((time) => now - time < 60 * 60_000);
      if (times.length >= 20)
        return json(res, 429, {
          error: 'Too many checks. Please wait before trying again.',
        });
      times.push(now);
      contactCheckRate.set(ip, times);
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
    let driveFiles = [];
    try {
      driveFiles = JSON.parse(await readFile(driveCatalogPath, 'utf8'));
    } catch {
      driveFiles = db.lectures || [];
    }
    // Year roots come from the Drive catalog with fixed names and order (see scripts/update-drive-catalog.py).
    // A dashboard lecture entry that points at one of those roots (or at a year's source folder, marked
    // with `by`) is the same folder, so it is not listed twice.
    const rootUrls = new Set(
      driveFiles
        .filter(
          (item) =>
            item.type === 'folder' && (['المجلد الرئيسي', 'Year root'].includes(item.note) || item.by),
        )
        .map((item) => item.url),
    );
    const mergedRoots = new Set(
      (db.lectures || []).filter((item) => rootUrls.has(item.url)).map((item) => item.id),
    );
    const extraLectures = (db.lectures || []).filter(
      (item) => !Array.isArray(item.folders) && !mergedRoots.has(item.id),
    );
    driveFiles.push(
      ...extraLectures.map((item) => ({
        ...item,
        id: item.id || item.url,
        type: 'file',
        file: true,
        categoryEn: item.categoryEn || item.category || '',
      })),
    );
    return json(res, 200, {
      ...db,
      driveFiles,
      emailNotificationsEnabled: emailNotificationsEnabled(),
      firebaseAuthEnabled: firebaseConfigured(),
      contentStoragePersistent: firebaseConfigured(),
      // Firebase SMS needs the paid Blaze plan; keep phone sign-in hidden unless explicitly enabled.
      phoneAuthEnabled: firebaseConfigured() && process.env.PHONE_AUTH_ENABLED === 'true',
    });
  }
  if (req.method === 'GET' && url.pathname === '/api/slides-models')
    return json(res, 200, { models: firebaseConfigured() ? await slidesPublicModels(firebase().db) : [] });
  // The big lecture PDF skips the Vercel proxy and goes straight to this server, so this one route allows that origin.
  if (url.pathname === '/api/firebase/slides/upload') {
    const origin = String(req.headers.origin || '');
    if (origin === NEW_SITE) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Vary', 'Origin');
    }
    if (req.method === 'OPTIONS') {
      res.writeHead(204, {
        'Access-Control-Allow-Methods': 'POST',
        'Access-Control-Allow-Headers': 'Authorization, Content-Type',
        'Access-Control-Max-Age': '600',
      });
      return res.end();
    }
    if (!sameOrigin(req)) return json(res, 403, { error: 'Cross-site request blocked.' });
  }
  if (url.pathname.startsWith('/api/firebase/')) {
    if (!firebaseConfigured())
      return json(res, 503, {
        error: 'Firebase is not configured. Connect the Firebase web app and Admin SDK credentials.',
      });
    try {
      const decoded = await verifiedFirebaseUser(req),
        { db } = firebase(),
        ref = db.collection('users').doc(decoded.uid);
      if (
        url.pathname.startsWith('/api/firebase/slides/') &&
        (await handleStudentSlides(req, res, url, { db, decoded, ref, json, body }))
      )
        return;
      if (req.method === 'GET' && url.pathname === '/api/firebase/profile') {
        const snap = await ref.get();
        return json(res, 200, { profile: snap.exists ? snap.data() : null });
      }
      // Changing the account email: the confirmation link goes to the new address in the branded design.
      if (req.method === 'POST' && url.pathname === '/api/firebase/email-change') {
        if (!mailConfigured())
          return json(res, 503, { code: 'mail-off', error: 'Branded email is not configured.' });
        const d = await body(req, 4000),
          newEmail = String(d.newEmail || '')
            .trim()
            .toLowerCase();
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(newEmail))
          return json(res, 400, { error: 'اكتب بريد إلكتروني صحيح.' });
        if (!withinRate(authMailRate, decoded.uid, 5))
          return json(res, 429, { error: 'طلبات كتير في وقت قصير. استنى شوية وجرّب تاني.' });
        const { auth } = firebase(),
          user = await auth.getUser(decoded.uid);
        if (!user.email) return json(res, 400, { error: 'الحساب ده مالوش بريد حالي.' });
        try {
          await auth.getUserByEmail(newEmail);
          return json(res, 409, { error: 'البريد ده مستخدم في حساب تاني.' });
        } catch (error) {
          if (error.code !== 'auth/user-not-found') throw error;
        }
        const link = await auth.generateVerifyAndChangeEmailLink(user.email, newEmail, {
          url: `${linkOrigin()}/profile`,
        });
        await sendAuthEmail('verify', newEmail, link);
        return json(res, 200, { ok: true });
      }
      if (req.method === 'GET' && url.pathname === '/api/firebase/messages') {
        const snap = await ref.collection('messages').orderBy('createdAt', 'desc').limit(150).get();
        return json(res, 200, {
          messages: snap.docs.map((x) => ({
            id: x.id,
            ...x.data(),
            sender: senderOf(x.data()),
          })),
        });
      }
      if (req.method === 'POST' && url.pathname === '/api/firebase/messages') {
        const d = await body(req, 20_000),
          text = String(d.message || '').trim();
        if (!text) return json(res, 400, { error: 'اكتب الرسالة الأول.' });
        if (text.length > 2000) return json(res, 400, { error: 'الرسالة طويلة. الحد 2000 حرف.' });
        const profile = await ref.get();
        if (!profile.exists) return json(res, 403, { error: 'كمّل ملفك الشخصي الأول.' });
        if (!messageAllowed(decoded.uid))
          return json(res, 429, {
            error: 'بعت رسايل كتير في وقت قصير. استنى شوية وجرّب تاني.',
          });
        const doc = await ref.collection('messages').add({
          subject: '',
          message: text,
          from: String(profile.data().name || '').slice(0, 160),
          sender: 'user',
          createdAt: FieldValue.serverTimestamp(),
          readAt: FieldValue.serverTimestamp(),
          adminReadAt: null,
        });
        await ref.set(threadUpdate('user', text), { merge: true });
        bump('threads', decoded.uid);
        // The owner gets the message by email too; the student's reply never waits on it.
        if (mailConfigured() && emailNotificationsEnabled()) {
          const data = profile.data();
          sendMessageNotice(PROFILE_NOTICE_TO, { ...data, id: decoded.uid }, text, {
            photo: photoFrom(data.picture),
            count: Number(data.thread?.adminUnread || 0) + 1,
          }).catch((error) => console.error('Message notice email failed:', error.message));
        }
        return json(res, 200, { ok: true, id: doc.id });
      }
      const readMessage = url.pathname.match(/^\/api\/firebase\/messages\/([A-Za-z0-9_-]+)\/read$/);
      if (req.method === 'POST' && readMessage) {
        const message = ref.collection('messages').doc(readMessage[1]);
        if (!(await message.get()).exists) return json(res, 404, { error: 'الرسالة مش موجودة.' });
        await message.update({ readAt: FieldValue.serverTimestamp() });
        bump('threads', decoded.uid);
        return json(res, 200, { ok: true });
      }
      if (
        (req.method === 'POST' &&
          ['/api/firebase/register', '/api/firebase/profile'].includes(url.pathname)) ||
        (req.method === 'PUT' && url.pathname === '/api/firebase/profile')
      ) {
        if (!decoded.email_verified && !decoded.phone_number)
          return json(res, 403, {
            error: 'Verify your email or phone before saving a profile.',
          });
        const d = await body(req, 5_000_000);
        if (!String(d.name || '').trim() || !['male', 'female', 'other'].includes(d.gender))
          return json(res, 400, {
            error: 'Please complete your name and gender.',
          });
        const picture = String(d.picture || '').slice(0, 700_000);
        if (
          picture &&
          !(
            /^\/avatars\/(art|sci)-(0[1-9]|10)\.svg$/.test(picture) ||
            /^data:image\/(png|jpeg|webp);base64,/.test(picture) ||
            /^https:\/\//.test(picture)
          )
        )
          return json(res, 400, { error: 'Unsupported profile image.' });
        const before = await ref.get(),
          profile = {
            id: decoded.uid,
            name: String(d.name).trim().slice(0, 160),
            firstName: String(d.firstName || '')
              .trim()
              .slice(0, 60),
            fatherName: String(d.fatherName || '')
              .trim()
              .slice(0, 60),
            lastName: String(d.lastName || '')
              .trim()
              .slice(0, 60),
            gender: d.gender,
            email: decoded.email || null,
            phone: decoded.phone_number || null,
            picture,
            providers: decoded.firebase?.sign_in_provider ? [decoded.firebase.sign_in_provider] : [],
            createdAt: before.exists ? before.get('createdAt') : FieldValue.serverTimestamp(),
            updatedAt: FieldValue.serverTimestamp(),
          };
        const changedFields = before.exists
          ? ['name', 'firstName', 'fatherName', 'lastName', 'gender', 'email', 'phone', 'picture'].filter(
              (key) => String(before.get(key) || '') !== String(profile[key] || ''),
            )
          : [];
        await ref.set(profile, { merge: true });
        let emailSent = false;
        if ((!before.exists || changedFields.length) && emailNotificationsEnabled()) {
          try {
            const photoAttachment = photoFrom(profile.picture);
            await sendRegistrationEmail(profile, before.exists, photoAttachment, changedFields);
            emailSent = true;
          } catch (error) {
            console.error('Profile notification email failed:', error.message);
          }
        }
        return json(res, before.exists ? 200 : 201, {
          ok: true,
          emailSent,
          profile: { ...profile, createdAt: undefined, updatedAt: undefined },
        });
      }
    } catch (error) {
      if (!error.status)
        console.error('Firebase request failed:', url.pathname, error.code || '', error.message);
      const sessionEnded =
        /^auth\/(id-token-(revoked|expired)|user-disabled|user-not-found|argument-error)$/.test(
          error.code || '',
        );
      return json(res, error.status || (sessionEnded ? 401 : 500), {
        error: error.status
          ? error.message
          : sessionEnded
            ? 'جلسة الدخول انتهت. سجّل دخولك تاني وكمّل.'
            : 'حصلت مشكلة في الحفظ. جرّب تاني بعد شوية.',
      });
    }
  }
  // Machine endpoints for the Drive sync workflow: Bearer SYNC_REPORT_TOKEN, no cookies, no browser access.
  if (url.pathname.startsWith('/api/sync/')) {
    if (!(await syncCallerValid(req))) return json(res, 401, { error: 'Invalid sync credentials.' });
    if (req.method === 'POST' && url.pathname === '/api/sync/report') {
      const run = cleanSyncReport(await body(req, 200_000));
      if (!run)
        return json(res, 400, {
          error: 'Report does not match the expected schema.',
        });
      if (!firebaseConfigured()) return json(res, 503, { error: 'Firebase is not configured.' });
      const { db } = firebase();
      await db
        .collection('syncRuns')
        .doc(run.runId)
        .set({ ...run, receivedAt: FieldValue.serverTimestamp() });
      await db
        .collection('syncState')
        .doc('latest')
        .set(
          {
            lastRun: syncRunSummary(run),
            updatedAt: FieldValue.serverTimestamp(),
            // A finished full sync (not a dry run) resets the clock for the next automatic one.
            ...(run.status === 'success' && run.mode === 'write'
              ? { lastSyncAt: run.finishedAt || new Date().toISOString() }
              : {}),
          },
          { merge: true },
        );
      // Keep only the newest runs so the collection stays small.
      const old = await db
        .collection('syncRuns')
        .orderBy('receivedAt', 'desc')
        .offset(SYNC_RUNS_KEPT)
        .limit(100)
        .get();
      if (!old.empty) {
        const batch = db.batch();
        old.docs.forEach((doc) => batch.delete(doc.ref));
        await batch.commit();
      }
      bump('sync');
      return json(res, 200, { ok: true, runId: run.runId });
    }
    if (req.method === 'GET' && url.pathname === '/api/sync/state') {
      if (!firebaseConfigured()) return json(res, 503, { error: 'Firebase is not configured.' });
      const state = await firebase().db.collection('syncState').doc('latest').get();
      return json(res, 200, {
        paused: state.exists && state.get('paused') === true,
        runRequest: publicRunRequest(state.exists ? state.get('runRequest') : null),
      });
    }
    // The workflow's hourly check takes a queued dashboard request, exactly once.
    if (req.method === 'POST' && url.pathname === '/api/sync/claim') {
      if (!firebaseConfigured()) return json(res, 503, { error: 'Firebase is not configured.' });
      const { db } = firebase(),
        ref = db.collection('syncState').doc('latest');
      const result = await db.runTransaction(async (tx) => {
        const snap = await tx.get(ref),
          request = snap.exists ? snap.get('runRequest') || null : null;
        if (request)
          tx.update(ref, {
            runRequest: FieldValue.delete(),
            runRequestClaimedAt: FieldValue.serverTimestamp(),
          });
        return {
          request,
          paused: snap.exists && snap.get('paused') === true,
          lastSyncAt: snap.exists ? snap.get('lastSyncAt') || null : null,
        };
      });
      if (result.request) bump('sync');
      return json(res, 200, {
        request: publicRunRequest(result.request),
        paused: result.paused,
        lastSyncAt: result.lastSyncAt,
      });
    }
    return json(res, 404, { error: 'Not found' });
  }
  if (req.method === 'POST' && ['/api/register', '/api/profile/update'].includes(url.pathname)) {
    return json(res, 503, {
      error: 'Verified registration is available only through Firebase Auth.',
    });
  }
  if (url.pathname.startsWith('/api/admin')) {
    if (req.method !== 'GET' && !sameOrigin(req))
      return json(res, 403, { error: 'Cross-site request blocked.' });
    if (req.method === 'POST' && url.pathname === '/api/admin/login') {
      await loadSavedAdmin();
      if (!adminConfigured())
        return json(res, 503, {
          error: 'Admin password is not configured. Set ADMIN_PASSWORD before starting the server.',
        });
      if (!withinRate(adminLoginRate, clientIp(req), 8, 15 * 60_000))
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
        return json(res, 503, { error: 'Site email is not connected, so a reset link cannot be sent.', code: 'mail-off' });
      if (!withinRate(adminResetRate, `ask:${clientIp(req)}`, 3) || !withinRate(adminResetRate, 'ask:all', 6))
        return json(res, 429, { error: 'Too many reset emails. Wait an hour and try again.' });
      const token = crypto.randomBytes(32).toString('hex');
      await firebase()
        .db.collection('syncSecrets')
        .doc('adminReset')
        .set({ hash: sha256(token), expires: Date.now() + 30 * 60_000 });
      await sendAuthEmail('adminReset', adminResetTo(), `${linkOrigin()}/admin#reset=${token}`);
      await audit(req, 'admin.password.reset-request');
      return json(res, 200, { ok: true, to: maskEmail(adminResetTo()) });
    }
    if (req.method === 'POST' && url.pathname === '/api/admin/reset') {
      if (!firebaseConfigured()) return json(res, 503, { error: 'Firebase is not configured.' });
      if (!withinRate(adminResetRate, `use:${clientIp(req)}`, 10, 15 * 60_000))
        return json(res, 429, { error: 'Too many attempts. Wait 15 minutes and try again.' });
      const d = await body(req, 4000),
        ref = firebase().db.collection('syncSecrets').doc('adminReset'),
        saved = (await ref.get()).data();
      const given = Buffer.from(sha256(d.token || ''), 'hex'),
        stored = Buffer.from(saved?.hash || '', 'hex');
      if (!saved || saved.expires < Date.now() || given.length !== stored.length || !crypto.timingSafeEqual(given, stored))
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
        return json(res, 503, { error: 'Firebase must be configured before the password can be changed here.' });
      if (!withinRate(adminPasswordRate, clientIp(req), 6, 15 * 60_000))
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
    if (req.method === 'GET' && url.pathname === '/api/admin/users') {
      if (!firebaseConfigured())
        return json(res, 503, {
          error: 'Firebase must be configured before accounts can be managed.',
        });
      const query = (url.searchParams.get('q') || '').trim().toLocaleLowerCase(),
        { auth, db } = firebase(),
        accounts = [];
      // listUsers returns at most 1,000 accounts per page; follow the page token so search covers everyone.
      let pageToken;
      do {
        const page = await auth.listUsers(1000, pageToken);
        accounts.push(...page.users);
        pageToken = page.pageToken;
      } while (pageToken && accounts.length < 20_000);
      const profiles = await db.collection('users').get();
      const byId = new Map(profiles.docs.map((x) => [x.id, x.data()]));
      const matches = accounts
        .map((u) => {
          const p = byId.get(u.uid) || {};
          return {
            id: u.uid,
            name: p.name || u.displayName || '',
            email: u.email || '',
            phone: u.phoneNumber || '',
            gender: p.gender || '',
            picture: p.picture || '',
            createdAt: u.metadata.creationTime || '',
          };
        })
        .filter(
          (u) =>
            !query ||
            [u.id, u.name, u.email, u.phone].some((v) => String(v).toLocaleLowerCase().includes(query)),
        );
      return json(res, 200, {
        users: matches.slice(0, 200),
        total: accounts.length,
        matched: matches.length,
      });
    }
    if (url.pathname === '/api/admin/slides/check' && req.method === 'POST')
      return json(res, 200, { routes: await checkSlideRoutes() });
    if (url.pathname === '/api/admin/slides') {
      if (!firebaseConfigured()) return json(res, 503, { error: 'Firebase is not configured.' });
      const { db } = firebase();
      if (req.method === 'GET') return json(res, 200, await slidesAdminStatus(db));
      if (req.method === 'POST') {
        const config = await saveSlidesConfig(db, await body(req, 4000));
        await audit(req, 'slides.config');
        runSlideQueue(db).catch((e) => console.error('[slides]', e.message));
        return json(res, 200, { config });
      }
    }
    if (url.pathname.startsWith('/api/admin/gmail')) {
      if (!firebaseConfigured()) return json(res, 503, { error: 'Firebase is not configured.' });
      if (req.method !== 'GET' && !strictSameOrigin(req))
        return json(res, 403, { error: 'Cross-site request blocked.' });
      const ref = firebase().db.collection('syncSecrets').doc('gmail');
      if (req.method === 'GET' && url.pathname === '/api/admin/gmail') {
        const saved = (await ref.get()).data() || {};
        return json(res, 200, {
          mode: gmailMode(),
          connected: Boolean(saved.refreshToken),
          account: saved.account || null,
          clientId: saved.clientId || null,
          redirectUri: gmailRedirect(),
        });
      }
      if (req.method === 'POST' && url.pathname === '/api/admin/gmail/connect') {
        const d = await body(req, 4000),
          saved = (await ref.get()).data() || {},
          clientId = String(d.clientId || saved.clientId || '').trim(),
          clientSecret = String(d.clientSecret || saved.clientSecret || '').trim();
        if (!/^[\w-]+\.apps\.googleusercontent\.com$/.test(clientId))
          return json(res, 400, { code: 'bad_client', error: 'This does not look like a Google Client ID.' });
        if (!/^[\w-]{20,100}$/.test(clientSecret))
          return json(res, 400, {
            code: 'bad_secret',
            error: 'This does not look like a Google client secret.',
          });
        await ref.set({ clientId, clientSecret }, { merge: true });
        await audit(req, 'gmail.client.save');
        return json(res, 200, { url: gmailAuthUrl(clientId, process.env.GMAIL_USER) });
      }
      if (req.method === 'DELETE' && url.pathname === '/api/admin/gmail') {
        await ref.delete();
        await loadSavedGmail(true);
        await audit(req, 'gmail.disconnect');
        return json(res, 200, { ok: true });
      }
      if (req.method === 'POST' && url.pathname === '/api/admin/gmail/test') {
        const d = await body(req, 2000),
          to = String(d.to || '')
            .trim()
            .toLowerCase();
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to))
          return json(res, 400, { error: 'اكتب بريد إلكتروني صحيح.' });
        if (!mailConfigured()) return json(res, 503, { error: 'Gmail مش متربط لسه.' });
        try {
          if (d.kind === 'chat')
            await sendMessageNotice(
              to,
              {
                id: 'sample-account',
                firstName: 'أحمد',
                name: 'أحمد محمد السيد (تجربة)',
                email: 'ahmed.sample@gmail.com',
                phone: '+201012345678',
              },
              'السلام عليكم، ملفات سكشن الكيمياء العملي بتاعة الأسبوع ده مش ظاهرة عندي في صفحة المحاضرات.\nممكن تشوفوها؟ شكراً جداً على الموقع ❤',
              { count: 2 },
            );
          else if (d.kind === 'profile')
            await sendProfileNotice(to, {
              id: 'sample-account',
              firstName: 'أحمد',
              fatherName: 'محمد',
              lastName: 'السيد',
              name: 'أحمد محمد السيد (تجربة)',
              email: 'ahmed.sample@gmail.com',
              phone: '+201012345678',
              gender: 'male',
              picture: '/avatars/art-03.svg',
              providers: ['password'],
            });
          else
            await sendAuthEmail('message', to, `${NEW_SITE}/profile`, {
              subject: 'رسالة تجربة',
              message: 'لو الرسالة دي وصلتك يبقى إيميل الموقع شغال تمام ✓',
            });
        } catch (error) {
          console.error('Gmail test failed:', error.message);
          return json(res, 502, { error: `فشل الإرسال: ${error.message}` });
        }
        return json(res, 200, { ok: true });
      }
      return json(res, 404, { error: 'Not found' });
    }
    if (url.pathname.startsWith('/api/admin/sync/')) {
      if (req.method !== 'GET' && !strictSameOrigin(req))
        return json(res, 403, { error: 'Cross-site request blocked.' });
      const dispatch = await dispatchToken();
      const dispatchConfigured = Boolean(dispatch.token);
      if (req.method === 'GET' && url.pathname === '/api/admin/sync/status') {
        const config = {
          dispatchConfigured,
          dispatchSource: dispatch.source,
          dispatchLast4: dispatch.last4 || null,
          dispatchExpired: dispatch.expired === true,
          reportConfigured: true,
          workflowUrl: `https://github.com/${syncRepo()}/actions/workflows/${SYNC_WORKFLOW}`,
          firebaseConfigured: firebaseConfigured(),
          schedule: 'كل ساعتين تقريبًا',
          nextRun: nextSyncRun(),
          nextCheck: nextSyncCheck(),
        };
        if (!firebaseConfigured())
          return json(res, 200, {
            ...config,
            paused: false,
            latest: null,
            runs: [],
          });
        const { db } = firebase();
        const [state, runs] = await Promise.all([
          db.collection('syncState').doc('latest').get(),
          db.collection('syncRuns').orderBy('receivedAt', 'desc').limit(20).get(),
        ]);
        const all = runs.docs.map((doc) => ({
          ...doc.data(),
          receivedAt: firestoreTime(doc.get('receivedAt')),
        }));
        // A run counts as running from when it was started or claimed until its report arrives.
        const started = Math.max(
            Date.parse(firestoreTime(state.exists ? state.get('runStartedAt') : null) || 0) || 0,
            Date.parse(firestoreTime(state.exists ? state.get('runRequestClaimedAt') : null) || 0) || 0,
          ),
          lastReport = Date.parse(all[0]?.receivedAt || 0) || 0;
        return json(res, 200, {
          ...config,
          runningSince:
            started > lastReport && Date.now() - started < 60 * 60_000
              ? new Date(started).toISOString()
              : null,
          paused: state.exists && state.get('paused') === true,
          runRequest: publicRunRequest(state.exists ? state.get('runRequest') : null),
          lastSyncAt: state.exists ? state.get('lastSyncAt') || null : null,
          nextRun: syncDueAt(state.exists ? state.get('lastSyncAt') : null),
          latest: all[0] || null,
          runs: all.map(syncRunSummary),
        });
      }
      if (req.method === 'POST' && url.pathname === '/api/admin/sync/run') {
        const d = await body(req, 2000);
        const dryRun = d.dryRun !== false,
          allowRemovals = d.allowRemovals === true;
        const status = dispatchConfigured
          ? await dispatchSync(dispatch.token, { dryRun, allowRemovals })
          : null;
        const tokenDied = status === 401 && dispatch.source === 'dashboard';
        if (tokenDied) await dropDeadToken(dispatch);
        if (!dispatchConfigured || tokenDied) {
          // No working GitHub token: queue the request; the workflow's hourly check starts it.
          if (!firebaseConfigured()) return json(res, 503, { error: 'Firebase is not configured.' });
          await firebase()
            .db.collection('syncState')
            .doc('latest')
            .set(
              {
                runRequest: {
                  dryRun,
                  allowRemovals,
                  requestedAt: FieldValue.serverTimestamp(),
                },
              },
              { merge: true },
            );
          await audit(req, 'sync.run.queued', { dryRun, allowRemovals });
          bump('sync');
          return json(res, 200, {
            ok: true,
            queued: true,
            tokenExpired: tokenDied,
            startsBy: nextSyncCheck(),
            dryRun,
            allowRemovals,
          });
        }
        if (status !== 204)
          return json(res, 502, {
            error: `GitHub refused the run request (HTTP ${status}).`,
            code: `github_${status}`,
          });
        await audit(req, 'sync.run', { dryRun, allowRemovals });
        return json(res, 200, { ok: true, dryRun, allowRemovals });
      }
      if (req.method === 'DELETE' && url.pathname === '/api/admin/sync/run') {
        if (!firebaseConfigured()) return json(res, 503, { error: 'Firebase is not configured.' });
        await firebase()
          .db.collection('syncState')
          .doc('latest')
          .set({ runRequest: FieldValue.delete() }, { merge: true });
        await audit(req, 'sync.run.cancelled');
        bump('sync');
        return json(res, 200, { ok: true });
      }
      if (req.method === 'POST' && url.pathname === '/api/admin/sync/github-token') {
        if (!firebaseConfigured()) return json(res, 503, { error: 'Firebase is not configured.' });
        const d = await body(req, 2000),
          token = String(d.token || '').trim();
        if (!/^(github_pat_|ghp_)[A-Za-z0-9_]{20,250}$/.test(token))
          return json(res, 400, {
            error: 'This does not look like a GitHub token.',
            code: 'bad_format',
          });
        // Check the token can see this workflow before saving it.
        const check = await fetch(
          `https://api.github.com/repos/${syncRepo()}/actions/workflows/${SYNC_WORKFLOW}`,
          { headers: githubHeaders(token), signal: AbortSignal.timeout(15000) },
        );
        if (check.status !== 200)
          return json(res, 400, {
            error: `GitHub rejected the token (HTTP ${check.status}).`,
            code: `github_${check.status}`,
          });
        await firebase()
          .db.collection('syncSecrets')
          .doc('github')
          .set({
            token,
            last4: token.slice(-4),
            savedAt: FieldValue.serverTimestamp(),
          });
        dashboardToken = { at: 0, value: null };
        await audit(req, 'sync.github_token.save');
        return json(res, 200, { ok: true, last4: token.slice(-4) });
      }
      if (req.method === 'DELETE' && url.pathname === '/api/admin/sync/github-token') {
        if (!firebaseConfigured()) return json(res, 503, { error: 'Firebase is not configured.' });
        await firebase().db.collection('syncSecrets').doc('github').delete();
        dashboardToken = { at: 0, value: null };
        await audit(req, 'sync.github_token.remove');
        return json(res, 200, { ok: true });
      }
      if (req.method === 'POST' && url.pathname === '/api/admin/sync/pause') {
        if (!firebaseConfigured()) return json(res, 503, { error: 'Firebase is not configured.' });
        const d = await body(req, 2000);
        if (typeof d.paused !== 'boolean') return json(res, 400, { error: 'paused must be true or false.' });
        await firebase()
          .db.collection('syncState')
          .doc('latest')
          .set({ paused: d.paused, pausedChangedAt: FieldValue.serverTimestamp() }, { merge: true });
        await audit(req, d.paused ? 'sync.pause' : 'sync.resume');
        bump('sync');
        return json(res, 200, { ok: true, paused: d.paused });
      }
      return json(res, 404, { error: 'Not found' });
    }
    if (req.method === 'GET' && url.pathname === '/api/admin/audience') {
      if (!firebaseConfigured()) return json(res, 503, { error: 'Firebase is not configured.' });
      const count = await firebase().db.collection('users').count().get();
      return json(res, 200, {
        profiles: count.data().count,
        broadcastLimit: 500,
      });
    }
    if (req.method === 'POST' && url.pathname === '/api/admin/email') {
      // In-site delivery never depends on email; email is an extra copy only when Resend is set up.
      if (!firebaseConfigured()) return json(res, 503, { error: 'Firebase لازم يكون متوصل الأول.' });
      const emailEnabled = emailNotificationsEnabled();
      const d = await body(req),
        subject = String(d.subject || '').trim(),
        message = String(d.message || '').trim();
      if (!subject || !message) return json(res, 400, { error: 'اكتب العنوان ونص الرسالة.' });
      const { db } = firebase();
      let targets = [];
      if (d.mode === 'all')
        targets = (await db.collection('users').limit(500).get()).docs.map((x) => ({
          id: x.id,
          ...x.data(),
        }));
      else {
        const target = String(d.target || '').trim();
        if (!target)
          return json(res, 400, {
            error: 'اكتب ID الحساب أو الإيميل أو رقم الموبايل.',
          });
        let snapshot;
        if (target.includes('@'))
          snapshot = await db.collection('users').where('email', '==', target.toLowerCase()).limit(1).get();
        else if (target.startsWith('+'))
          snapshot = await db.collection('users').where('phone', '==', target).limit(1).get();
        else {
          const doc = await db.collection('users').doc(target).get();
          snapshot = { docs: doc.exists ? [doc] : [] };
        }
        targets = snapshot.docs.map((x) => ({ id: x.id, ...x.data() }));
      }
      if (!targets.length) return json(res, 404, { error: 'مفيش حساب بالبيانات دي.' });
      let emailSent = 0,
        emailFailed = 0,
        inAppDelivered = 0;
      for (const target of targets) {
        try {
          await db.collection('users').doc(target.id).collection('messages').add({
            subject,
            message,
            from: 'Morfi',
            sender: 'admin',
            createdAt: FieldValue.serverTimestamp(),
            readAt: null,
          });
          await db
            .collection('users')
            .doc(target.id)
            .set(threadUpdate('admin', `${subject} — ${message}`), {
              merge: true,
            });
          bump('threads', target.id);
          inAppDelivered++;
        } catch {
          continue;
        }
        const address = String(target.email || '')
          .trim()
          .toLowerCase();
        if (emailEnabled && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(address)) {
          try {
            await sendManagedEmail(address, subject, message);
            emailSent++;
          } catch {
            emailFailed++;
          }
        }
      }
      return json(res, 200, {
        ok: true,
        matched: targets.length,
        inAppDelivered,
        emailSent,
        emailFailed,
        emailEnabled,
        limit: d.mode === 'all' ? 500 : 1,
      });
    }
    if (url.pathname === '/api/admin/threads' || url.pathname.startsWith('/api/admin/threads/')) {
      if (req.method !== 'GET' && !strictSameOrigin(req))
        return json(res, 403, { error: 'Cross-site request blocked.' });
      if (!firebaseConfigured()) return json(res, 503, { error: 'Firebase لازم يكون متوصل الأول.' });
      const { db } = firebase();
      if (req.method === 'GET' && url.pathname === '/api/admin/threads') {
        const snap = await db.collection('users').orderBy('thread.lastAt', 'desc').limit(100).get();
        return json(res, 200, {
          threads: snap.docs.map((x) => {
            const p = x.data();
            return {
              id: x.id,
              name: p.name || '',
              picture: String(p.picture || '').startsWith('data:') ? '' : p.picture || '',
              contact: p.email || p.phone || '',
              thread: p.thread || {},
            };
          }),
        });
      }
      const threadMatch = url.pathname.match(/^\/api\/admin\/threads\/([A-Za-z0-9_-]{1,128})$/);
      if (!threadMatch) return json(res, 404, { error: 'Not found' });
      const userRef = db.collection('users').doc(threadMatch[1]),
        user = await userRef.get();
      if (!user.exists) return json(res, 404, { error: 'الحساب ده مش موجود.' });
      if (req.method === 'GET') {
        const snap = await userRef.collection('messages').orderBy('createdAt', 'desc').limit(200).get(),
          messages = snap.docs.map((x) => ({ id: x.id, ...x.data(), sender: senderOf(x.data()) })).reverse();
        const batch = db.batch();
        snap.docs
          .filter((x) => senderOf(x.data()) === 'user' && !x.data().adminReadAt)
          .forEach((x) => batch.update(x.ref, { adminReadAt: FieldValue.serverTimestamp() }));
        batch.set(userRef, { thread: { adminUnread: 0 } }, { merge: true });
        await batch.commit();
        const p = user.data();
        return json(res, 200, {
          user: {
            id: user.id,
            name: p.name || '',
            contact: p.email || p.phone || '',
          },
          messages,
        });
      }
      if (req.method === 'POST') {
        const d = await body(req, 40_000),
          text = String(d.message || '').trim();
        if (!text) return json(res, 400, { error: 'اكتب الرد الأول.' });
        if (text.length > 10_000) return json(res, 400, { error: 'الرد طويل أوي.' });
        await userRef.collection('messages').add({
          subject: '',
          message: text,
          from: 'Morfi',
          sender: 'admin',
          createdAt: FieldValue.serverTimestamp(),
          readAt: null,
        });
        await userRef.set(threadUpdate('admin', text), { merge: true });
        bump('threads', userRef.id);
        return json(res, 200, { ok: true });
      }
      return json(res, 405, { error: 'Method not allowed' });
    }
    const match = url.pathname.match(/^\/api\/admin\/(subjects|lectures|advising|official)(?:\/([^/]+))?$/);
    if (match) {
      const [, key, id] = match,
        db = await readDB();
      db[key] = Array.isArray(db[key]) ? db[key] : [];
      if (req.method === 'GET') return json(res, 200, db[key]);
      if (req.method === 'POST' || req.method === 'PUT') {
        const item = await body(req),
          index = id ? db[key].findIndex((x) => x.id === id) : -1;
        if (id && index < 0) return json(res, 404, { error: 'Not found' });
        const obj = {
          ...cleanContentItem(item, id ? db[key][index] : {}),
          id: id || crypto.randomUUID(),
        };
        if (!obj.title || !obj.url || !safeUrl(obj.url))
          return json(res, 400, {
            error: 'A title and valid http(s) URL are required',
          });
        // Reject a link that another item already uses, but only when the link is new or being changed,
        // so older items that already share a link can still be edited.
        const previousUrl = id ? db[key][index].url : null;
        if (obj.url !== previousUrl && db[key].some((x) => x.id !== obj.id && x.url === obj.url))
          return json(res, 409, {
            error: 'This link already exists in this section.',
          });
        if (id) db[key][index] = obj;
        else db[key].unshift(obj);
        await saveDB(db);
        bump('site');
        return json(res, 200, obj);
      }
      if (req.method === 'DELETE' && id) {
        if (!db[key].some((x) => x.id === id)) return json(res, 404, { error: 'Not found' });
        db[key] = db[key].filter((x) => x.id !== id);
        await saveDB(db);
        bump('site');
        return json(res, 200, { ok: true });
      }
    }
  }
  return json(res, 404, { error: 'Not found' });
}
const appRoutes = ['/', '/subjects', '/lectures', '/slides', '/advising', '/official', '/developer', '/profile'];
const publicRoot = path.join(root, 'public');
async function sendFile(res, file, status = 200, extraHeaders = {}) {
  const ext = path.extname(file);
  // Code and pages must revalidate so a new deploy shows up at once; images rarely change and can be cached.
  const cache = ['.svg', '.png', '.jpg', '.webp', '.gif'].includes(ext)
    ? 'public, max-age=86400'
    : 'no-cache';
  res.writeHead(status, {
    ...securityHeaders,
    'Content-Type': mime[ext] || 'application/octet-stream',
    'Cache-Control': cache,
    ...extraHeaders,
  });
  res.end(await readFile(file));
}
// One request handler for both hosts: Render runs it as a normal server, Vercel calls it from api/index.js.
// The site moved to Vercel. Render now only answers /api (Vercel forwards its API calls here); anyone
// opening a page on the old address gets just a notice with the new link to the same page.
const NEW_SITE = 'https://capital-science-faculty.vercel.app';
function movedPage(res, url) {
  const target = escapeHtml(NEW_SITE + url.pathname + url.search);
  res.writeHead(200, {
    ...securityHeaders,
    'Content-Type': 'text/html; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end(`<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>رابط الموقع اتغيّر · Capital Science</title><style>
:root{color-scheme:light dark;--bg:light-dark(#f6f4ec,#0f1612);--card:light-dark(#fffdf8,#16201a);--ink:light-dark(#17241c,#e8eee5);--muted:light-dark(#66705f,#96a394);--line:light-dark(#e2dfd1,#253128);--primary:light-dark(#1d4632,#9fd6b0);--on:light-dark(#fffdf8,#0d1611);--gold:light-dark(#c98f36,#e6b964)}
*{box-sizing:border-box}body{margin:0;min-height:100vh;display:grid;place-items:center;padding:24px 16px;background:var(--bg);color:var(--ink);font:16px/1.7 'IBM Plex Sans Arabic',system-ui,sans-serif}
main{width:100%;max-width:460px;padding:32px 24px;border:1px solid var(--line);border-radius:24px;background:var(--card);text-align:center;box-shadow:0 30px 80px -30px #0006}
.mark{width:64px;height:64px;margin:0 auto 18px;display:grid;place-items:center;border-radius:18px;background:var(--gold);color:#1b1405;font:700 30px Georgia,serif}
h1{margin:0 0 8px;font-size:26px}p{margin:0 0 20px;color:var(--muted)}
.link{display:block;margin:0 0 20px;padding:12px;border-radius:14px;border:1px dashed var(--gold);font-weight:700;color:var(--ink);text-decoration:none;overflow-wrap:anywhere}
.go{display:inline-flex;align-items:center;justify-content:center;width:100%;min-height:52px;border-radius:999px;background:var(--primary);color:var(--on);font-weight:700;font-size:17px;text-decoration:none}
</style></head><body><main><div class="mark">C</div><h1>رابط الموقع اتغيّر!</h1><p>موقع Capital Science اتنقل لرابط جديد. احفظه واستخدمه من دلوقتي.</p><a class="link" dir="ltr" href="${target}">capital-science-faculty.vercel.app</a><a class="go" href="${target}">افتح الرابط الجديد</a></main><script>
// Carry this browser's saved preferences and email to the new address in the fragment (never sent to a server).
try {
  var data = {};
  ['cs-theme', 'cs-lang', 'cs-onboarding-version'].forEach(function (k) { var v = localStorage.getItem(k); if (v !== null) data[k] = v; });
  var p = JSON.parse(localStorage.getItem('cs-profile') || 'null');
  if (p && p.email) data['cs-profile'] = JSON.stringify({ email: p.email });
  if (Object.keys(data).length) {
    var b = new TextEncoder().encode(JSON.stringify(data)), s = '';
    b.forEach(function (c) { s += String.fromCharCode(c); });
    var tag = '#cs-move=' + btoa(s).split('+').join('-').split('/').join('_').replace(/=+$/, '');
    document.querySelectorAll('a').forEach(function (a) { a.href = a.href.split('#')[0] + tag; });
  }
} catch (e) {}
</script></body></html>`);
}
export async function handleRequest(req, res) {
  try {
    const url = new URL(req.url, 'http://localhost');
    if (url.pathname.startsWith('/api/')) return await api(req, res, url);
    if (String(req.headers.host || '').endsWith('onrender.com')) return movedPage(res, url);
    if (!['GET', 'HEAD'].includes(req.method)) return json(res, 405, { error: 'Method not allowed' });
    const route = url.pathname.length > 1 ? url.pathname.replace(/\/+$/, '') : url.pathname;
    if (route === '/admin') {
      res.setHeader(
        'Set-Cookie',
        `admin_session=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0${secureCookie()}`,
      );
      return sendFile(res, path.join(publicRoot, 'admin.html'), 200, {
        'Cache-Control': 'no-store',
      });
    }
    if (appRoutes.includes(route)) return sendFile(res, path.join(publicRoot, 'index.html'));
    if (route === '/favicon.ico') return sendFile(res, path.join(publicRoot, 'favicon.svg'));
    let rel;
    try {
      rel = decodeURIComponent(route);
    } catch {
      return json(res, 400, { error: 'Malformed URL' });
    }
    const file = path.resolve(publicRoot, `.${rel}`);
    const info = file.startsWith(publicRoot + path.sep) ? await stat(file).catch(() => null) : null;
    if (info?.isFile()) return sendFile(res, file);
    // Unknown pages get the app shell with a 404 status so the browser shows the designed not-found page.
    if (!path.extname(rel)) return sendFile(res, path.join(publicRoot, 'index.html'), 404);
    res.writeHead(404, {
      ...securityHeaders,
      'Content-Type': 'text/plain; charset=utf-8',
    });
    res.end('Not found');
  } catch (e) {
    if (res.headersSent) return res.end();
    json(res, e.message === 'Request too large' ? 413 : e.status || 500, {
      error: e.message === 'Request too large' ? 'Request too large' : e.status ? e.message : 'Server error',
    });
  }
}
if (!process.env.VERCEL) {
  http
    .createServer(handleRequest)
    .listen(Number(process.env.PORT || 3000), () =>
      console.log(`Capital Science Faculty is running on http://localhost:${process.env.PORT || 3000}`),
    );
  if (!process.env.FIREBASE_AUTH_EMULATOR_HOST) {
    setTimeout(autoSync, 60_000).unref();
    setInterval(autoSync, 10 * 60_000).unref();
  }
}
