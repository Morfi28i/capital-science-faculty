import { login } from '/dash/login.js';

const app = document.querySelector('#app');
let kind = 'subjects';
let items = [];
let editingId = null;
// Google sends the admin back with #gmail=<result> after the "Connect Gmail" button.
let gmailResult = (location.hash.match(/^#gmail=(\w+)$/) || [])[1];
if (gmailResult) {
  kind = 'messages';
  history.replaceState(null, '', location.pathname);
}
// The "new message" email links straight to its conversation with #thread=<account ID>.
let threadFromLink = (location.hash.match(/^#thread=([A-Za-z0-9_-]{1,128})$/) || [])[1];
if (threadFromLink) {
  kind = 'messages';
  history.replaceState(null, '', location.pathname);
}
// Shortcuts of the installed app open one section with #open=<section>.
const readOpen = () => {
  const section = (location.hash.match(/^#open=(messages|sync|health)$/) || [])[1];
  if (section) history.replaceState(null, '', location.pathname);
  return section;
};
kind = readOpen() || kind;
// The dashboard "forgot password" email links here with #reset=<one-time token>.
const readReset = () => {
  const token = (location.hash.match(/^#reset=([a-f0-9]{64})$/) || [])[1];
  if (token) history.replaceState(null, '', location.pathname);
  return token;
};
let resetToken = readReset();
const labels = {
  subjects: 'جروبات المواد',
  lectures: 'ملفات المحاضرات',
  advising: 'الإرشاد الأكاديمي',
  official: 'الجروبات الرسمية',
  messages: 'الرسائل',
  slides: 'لخصها تجيب عرقها',
  sync: 'مزامنة Drive',
  health: 'صحة الموقع',
};
const brand = `<a class="brand" href="/"><svg class="brand-logo" viewBox="0 0 64 64" aria-hidden="true"><rect width="64" height="64" rx="16" class="brand-logo-bg"/><ellipse cx="32" cy="32" rx="22" ry="9" fill="none" class="brand-logo-orbit" stroke-width="2.5" transform="rotate(-32 32 32)"/><path d="M41.5 22.5A13.5 13.5 0 1 0 41.5 41.5" fill="none" class="brand-logo-c" stroke-width="5.5" stroke-linecap="round"/><circle cx="47" cy="17" r="4.5" class="brand-logo-dot"/></svg><span class="brand-text"><span>CAPITAL <b>SCIENCE</b></span><small>ADMIN CONSOLE</small></span></a>`;
try {
  const theme = localStorage.getItem('cs-theme');
  if (theme === 'light' || theme === 'dark') document.documentElement.dataset.theme = theme;
} catch {}
function esc(value = '') {
  return String(value).replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
  );
}
async function req(url, opt = {}) {
  const r = await fetch(url, {
    ...opt,
    headers: { 'Content-Type': 'application/json', ...(opt.headers || {}) },
  });
  const d = await r.json().catch(() => ({}));
  if (r.status === 401 && !url.endsWith('/login')) {
    login('انتهت الجلسة. سجّل الدخول مرة أخرى.');
    throw Error('Sign in required');
  }
  if (!r.ok)
    throw Object.assign(Error(d.error || 'Request failed'), {
      code: d.code,
      status: r.status,
    });
  return d;
}
function publishSiteUpdate() {
  const event = { type: 'content-updated', at: Date.now() };
  try {
    const channel = new BroadcastChannel('capital-science-updates');
    channel.postMessage(event);
    channel.close();
  } catch {}
  try {
    localStorage.setItem('cs-site-updated', String(event.at));
  } catch {}
}
function toast(s) {
  document.querySelector('.toast')?.remove();
  const e = document.createElement('div');
  e.className = 'toast';
  e.setAttribute('role', 'status');
  e.textContent = s;
  document.body.append(e);
  setTimeout(() => e.remove(), 3200);
}
// ---------- Live updates ----------
// Every 3 seconds while the tab is visible, ask the server which data changed and refresh only the part
// of the open view that depends on it. /api/live reads no database, so polling it costs almost nothing.
let liveHandlers = {};
let liveLast = null;
let liveTimer = 0;
let liveStarted = false;
const onLive = (handlers) => (liveHandlers = handlers);
async function pollLive() {
  clearTimeout(liveTimer);
  if (!document.hidden) {
    try {
      const v = await (await fetch('/api/live', { cache: 'no-store' })).json();
      if (liveLast)
        for (const key of ['site', 'sync', 'threads']) if (v[key] !== liveLast[key]) liveHandlers[key]?.();
      liveLast = v;
      document.querySelector('.live-pill')?.classList.remove('offline');
    } catch {
      document.querySelector('.live-pill')?.classList.add('offline');
    }
  }
  liveTimer = setTimeout(pollLive, 3000);
}
function startLive() {
  if (liveStarted) return;
  liveStarted = true;
  pollLive();
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) pollLive();
  });
}
const livePill = '<span class="live-pill" title="بيتحدث لوحده من غير تحديث للصفحة"><i></i>مباشر</span>';
export function setKind(value) {
  kind = value;
}
export function setResetToken(value) {
  resetToken = value;
}
export function setItems(value) {
  items = value;
}
export function setEditingId(value) {
  editingId = value;
}
export function setThreadFromLink(value) {
  threadFromLink = value;
}
export function setGmailResult(value) {
  gmailResult = value;
}

export {
  app,
  brand,
  editingId,
  esc,
  gmailResult,
  items,
  kind,
  labels,
  livePill,
  onLive,
  publishSiteUpdate,
  readOpen,
  readReset,
  req,
  resetToken,
  startLive,
  threadFromLink,
  toast,
};
