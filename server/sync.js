import crypto from 'node:crypto';
import { FieldValue } from 'firebase-admin/firestore';

import { body, bump, json, strictSameOrigin } from './core.js';
import { audit, firebase, firebaseConfigured } from './firebase.js';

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
export async function syncRoutes(req, res, url) {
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
}
export async function adminSyncRoutes(req, res, url) {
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
          started > lastReport && Date.now() - started < 60 * 60_000 ? new Date(started).toISOString() : null,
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
}

export { autoSync, digest, text };
