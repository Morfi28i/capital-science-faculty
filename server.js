import { readFile, stat } from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';
import { siteStyle } from './server/assets.js';
import { readDriveCatalog, readLocalDB } from './server/content.js';
import { firebaseConfigured } from './server/firebase.js';
import { adminReportRoutes, reportRoutes } from './server/reports.js';
import { pageHtml, pages, robotsTxt, sitemapXml } from './server/pages.js';
import { siteSnapshots } from './server/site-payload.js';
import { adminRoutes } from './server/admin-api.js';
import { adminAuthRoutes, loadSavedAdmin, secureCookie } from './server/admin-auth.js';
import {
  NEW_SITE,
  contentSecurityPolicy,
  escapeHtml,
  json,
  mime,
  root,
  securityHeaders,
} from './server/core.js';
import { adminGmailRoutes, gmailCallbackRoute, loadSavedGmail } from './server/gmail.js';
import { publicRoutes } from './server/public-api.js';
import { studentRoutes } from './server/student-api.js';
import { adminSyncRoutes, autoSync, syncRoutes } from './server/sync.js';

// Each group of routes answers the requests it knows; the first one that answers ends the chain.
const routeGroups = [
  gmailCallbackRoute,
  publicRoutes,
  studentRoutes,
  syncRoutes,
  reportRoutes,
  // From here on adminAuthRoutes has already refused anyone who is not signed in to the dashboard.
  adminAuthRoutes,
  adminGmailRoutes,
  adminSyncRoutes,
  adminReportRoutes,
  adminRoutes,
];
// When the database does not answer, the visitor gets a clear reply instead of waiting for minutes. Lecture uploads,
// sync reports and other large bodies may honestly take longer, so they have no limit.
const deadlineMs = Number(process.env.API_DEADLINE_MS) || 25_000;
function startDeadline(req, res, url) {
  if (/\/(slides|sync)\b/.test(url.pathname) || Number(req.headers['content-length']) > 100_000) return;
  const timer = setTimeout(
    () => json(res, 503, { error: 'السيرفر بيرد ببطء دلوقتي. جرّب تاني بعد دقيقة.', code: 'timeout' }),
    deadlineMs,
  );
  res.once('close', () => clearTimeout(timer));
}
async function api(req, res, url) {
  startDeadline(req, res, url);
  await loadSavedGmail();
  await loadSavedAdmin();
  for (const group of routeGroups) {
    await group(req, res, url);
    if (res.headersSent || res.writableEnded) return;
  }
  return json(res, 404, { error: 'Not found' });
}
// SITE_DIR=dist serves the built site, to try exactly what goes live.
const publicRoot = path.join(root, process.env.SITE_DIR === 'dist' ? 'dist' : 'public');
async function sendFile(res, file, status = 200, extraHeaders = {}) {
  const ext = path.extname(file);
  // Code and pages must revalidate so a new deploy shows up at once; images rarely change and can be cached.
  const cache = ['.svg', '.png', '.jpg', '.webp', '.gif'].includes(ext)
    ? 'public, max-age=86400'
    : 'no-cache';
  res.writeHead(status, {
    ...securityHeaders,
    ...(ext === '.html' ? { 'Content-Security-Policy': contentSecurityPolicy } : {}),
    'Content-Type': mime[ext] || 'application/octet-stream',
    'Cache-Control': cache,
    ...extraHeaders,
  });
  res.end(await readFile(file));
}
async function sendPage(res, route) {
  const template = await readFile(path.join(root, 'public/index.html'), 'utf8');
  return sendText(res, '.html', pageHtml(template, route), route ? 200 : 404);
}
function sendText(res, ext, text, status = 200) {
  res.writeHead(status, {
    ...securityHeaders,
    ...(ext === '.html' ? { 'Content-Security-Policy': contentSecurityPolicy } : {}),
    'Content-Type': mime[ext],
    'Cache-Control': 'no-cache',
  });
  res.end(text);
}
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
    if (pages[route]) return sendPage(res, route);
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
    // Made by build.js for the live site; the local server makes them on request.
    if (rel === '/style.css') return sendText(res, '.css', await siteStyle(root));
    if (rel === '/robots.txt') return sendText(res, '.txt', robotsTxt);
    if (rel === '/sitemap.xml') return sendText(res, '.xml', sitemapXml);
    const snapshot = rel.match(/^\/snapshot\/(site|full)\.json$/);
    if (snapshot) {
      const db = await readLocalDB(),
        copies = siteSnapshots(db, await readDriveCatalog(db.lectures), firebaseConfigured());
      return sendText(res, '.json', JSON.stringify(snapshot[1] === 'site' ? copies.light : copies.full));
    }
    // Unknown pages get the app shell with a 404 status so the browser shows the designed not-found page.
    if (!path.extname(rel)) return sendPage(res, null);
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

export { api };
