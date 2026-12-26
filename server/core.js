import { readFileSync } from 'node:fs';
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { gzipSync } from 'node:zlib';

const root = process.cwd();
const authMailRate = new Map(),
  emailCheckRate = new Map(),
  contactCheckRate = new Map(),
  profileRate = new Map(),
  reportRate = new Map(),
  adminLoginRate = new Map();
// Rate-limit buckets live in memory; prune expired entries so they cannot grow without bound.
setInterval(() => {
  const now = Date.now();
  for (const bucket of [
    authMailRate,
    emailCheckRate,
    contactCheckRate,
    profileRate,
    reportRate,
    adminLoginRate,
  ])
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
  '.txt': 'text/plain; charset=utf-8',
  '.xml': 'application/xml; charset=utf-8',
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
// vercel.json holds the security headers for the live pages; the server sends the same ones from the same place.
const siteHeaders = Object.fromEntries(
  JSON.parse(readFileSync(path.join(root, 'vercel.json'), 'utf8')).headers[0].headers.map((h) => [
    h.key,
    h.value,
  ]),
);
// The page policy only matters on pages; every other answer gets the rest.
const { 'Content-Security-Policy': pagePolicy, ...securityHeaders } = siteHeaders;
// On the local test server the browser also talks to the Firebase Auth emulator.
const emulator = process.env.FIREBASE_AUTH_EMULATOR_HOST;
const contentSecurityPolicy = emulator
  ? pagePolicy.replace(/(connect-src|frame-src) /g, `$1 http://${emulator} `)
  : pagePolicy;
const json = (res, code, obj) => {
  // The request already got its answer, for example from the time limit in server.js.
  if (res.headersSent) return;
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
// The address of whoever connected to our host's edge. Unlike x-forwarded-for, a caller cannot make it up.
const edgeIp = (req) => String(req.headers['cf-connecting-ip'] || req.socket.remoteAddress || '');
// Allow a request only when its rolling one-hour window still has room.
function withinRate(bucket, key, max, windowMs = 60 * 60_000) {
  const now = Date.now(),
    times = (bucket.get(key) || []).filter((time) => now - time < windowMs);
  if (times.length >= max) return false;
  times.push(now);
  bucket.set(key, times);
  return true;
}
// Per-visitor limit that a made-up x-forwarded-for cannot dodge: the claimed address gets `max` tries, and the
// real connection gets `edgeMax`, which is higher because every visitor of the Vercel site shares its addresses.
function visitorAllowed(req, bucket, max, windowMs, edgeMax = max * 20) {
  return (
    withinRate(bucket, `edge:${edgeIp(req)}`, edgeMax, windowMs) &&
    withinRate(bucket, clientIp(req), max, windowMs)
  );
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
function strictSameOrigin(req) {
  try {
    if (!req.headers.origin) return false;
    const host = new URL(req.headers.origin).host;
    return host === req.headers.host || trustedOrigins.has(host);
  } catch {
    return false;
  }
}

const escapeHtml = (value) =>
  String(value ?? '').replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
  );
// One request handler for both hosts: Render runs it as a normal server, Vercel calls it from api/index.js.
// The site moved to Vercel. Render now only answers /api (Vercel forwards its API calls here); anyone
// opening a page on the old address gets just a notice with the new link to the same page.
const NEW_SITE = 'https://capital-science-faculty.vercel.app';
// Links in emails lead back to whichever of our addresses the request came from.
function linkOrigin(req) {
  try {
    const from = new URL(req.headers.origin || '');
    if (from.host === req.headers.host || trustedOrigins.has(from.host) || from.hostname === 'localhost')
      return from.origin;
  } catch {}
  return NEW_SITE;
}

export {
  contentSecurityPolicy,
  profileRate,
  reportRate,
  visitorAllowed,
  NEW_SITE,
  adminLoginRate,
  authMailRate,
  body,
  boot,
  bump,
  clientIp,
  contactCheckRate,
  emailCheckRate,
  escapeHtml,
  json,
  linkOrigin,
  live,
  mime,
  root,
  sameOrigin,
  securityHeaders,
  strictSameOrigin,
  withinRate,
};
