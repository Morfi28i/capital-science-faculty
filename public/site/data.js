import { loadMailbox } from '/site/mailbox.js';

import { render } from '/site/router.js';
import { getProfile } from '/site/session.js';
import { loadInbox } from '/site/shell.js';
import {
  db,
  loadFailed,
  setDb,
  setFirebaseEnabled,
  setLoadFailed,
  setPhoneAuthEnabled,
} from '/site/state.js';

// The Drive library is thousands of rows, so only the lecture page downloads it. Every other page uses the light
// copy of the site data, which carries its size (`driveCount`) and is marked `partial`.
const onLectures = () => location.pathname.startsWith('/lectures');
// The last data of each kind is kept in the browser so the next visit can draw at once: the API runs on a free
// host that can take a minute to wake up, and the page used to stay blank until it answered.
const cacheKeys = { light: 'cs-site-light', full: 'cs-site-cache' },
  latest = { light: '', full: '' };
// True once the library was read from the API and nothing changed since.
let libraryFresh = false;
function applySite(text) {
  const data = JSON.parse(text),
    kind = data.partial ? 'light' : 'full';
  if (data.partial && db.driveFiles) {
    data.driveFiles = db.driveFiles;
    delete data.partial;
  }
  setDb(data);
  latest[kind] = text;
  setFirebaseEnabled(db.firebaseAuthEnabled === true);
  setPhoneAuthEnabled(db.phoneAuthEnabled === true);
  setLoadFailed(false);
  try {
    localStorage.setItem(cacheKeys[kind], text);
  } catch {}
}
// A first visit draws from a small copy published with the site, so it never waits for the free API host to
// wake up. The lecture page needs the whole library, so it takes the full copy.
async function firstSite() {
  for (const address of onLectures()
    ? ['/snapshot/full.json', '/api/site']
    : ['/snapshot/site.json', '/api/site?light=1'])
    try {
      const response = await fetch(address);
      if (!response.ok) continue;
      applySite(await response.text());
      return true;
    } catch {}
  setLoadFailed(true);
  return false;
}
// What the open page shows from the site data, to redraw it only when that really changed.
function shownData() {
  const path = location.pathname.replace(/\/+$/, '') || '/',
    sorted = (value) =>
      JSON.stringify(value, (_, v) =>
        v && typeof v === 'object' && !Array.isArray(v)
          ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : 1)))
          : v,
      );
  if (path === '/')
    return sorted([db.subjects?.length, db.advising?.length, db.official?.length, db.driveCount]);
  if (path === '/lectures') {
    // Thousands of rows: only the fields a student sees, without the deep sort, which froze weak phones.
    return db.partial
      ? ''
      : db.driveFiles.map((f) => [f.id, f.parentId, f.title, f.url, f.type].join()).join('\n');
  }
  if (path === '/official') return sorted([db.official, db.contacts]);
  return ['/subjects', '/advising'].includes(path) ? sorted(db[path.slice(1)]) : 'none';
}
function cachedSite() {
  for (const key of onLectures() ? [cacheKeys.full] : [cacheKeys.light, cacheKeys.full])
    try {
      const text = localStorage.getItem(key);
      if (text) return (applySite(text), true);
    } catch {}
  return false;
}
// The lecture page asks for the library when it opens: the last copy first, then what is new.
let opening = null;
function openLibrary() {
  if (db.partial || !libraryFresh) opening ||= loadLibrary().finally(() => (opening = null));
}
async function loadLibrary() {
  if (db.partial && !loadFailed) {
    const loaded = cachedSite() || (await firstSite());
    if (onLectures()) render();
    if (!loaded) return;
  }
  await refreshSiteData();
}
// Several triggers (start-up, tab focus, other tabs) can ask at once; they share one request of each kind.
const refreshing = {};
function refreshSiteData() {
  const kind = onLectures() ? 'full' : 'light';
  refreshing[kind] ||= fetchSiteData(kind).finally(() => (refreshing[kind] = null));
  return refreshing[kind];
}
async function fetchSiteData(kind) {
  try {
    const response = await fetch(kind === 'light' ? '/api/site?light=1' : '/api/site', { cache: 'no-store' });
    if (!response.ok) return;
    const text = await response.text();
    // Re-render only when content actually changed, and never while a visitor is typing in a form,
    // otherwise returning to the tab would wipe half-filled profile fields or the open Drive folder.
    if (kind === 'full') libraryFresh = true;
    if (text === latest[kind] && !loadFailed) return;
    // A page that is still waiting for data, or says it could not load, is always redrawn.
    const waiting = loadFailed || (db.partial && onLectures()),
      before = shownData();
    applySite(text);
    if (
      !waiting &&
      (before === shownData() ||
        document.activeElement?.matches('input,select,textarea') ||
        document.querySelector('.onboarding'))
    )
      return;
    render();
  } catch {}
}
// Live updates: every 3 seconds while the page is visible, ask the server what changed. /api/live only
// returns change counters, so this is cheap; the site data or the inbox are fetched again only when
// their counter moved.
let liveLast = null,
  liveTimer = 0;
async function pollLive() {
  clearTimeout(liveTimer);
  if (!document.hidden) {
    try {
      const uid = getProfile()?.id || '',
        v = await (await fetch(`/api/live?u=${encodeURIComponent(uid)}`, { cache: 'no-store' })).json();
      if (liveLast) {
        if (v.site !== liveLast.site) {
          libraryFresh = false;
          refreshSiteData();
        }
        if (uid && v.user !== liveLast.user) {
          loadMailbox({ quiet: true });
          loadInbox();
          // Away from the inbox, a pulsing dot on the profile button says something new arrived.
          if (!document.querySelector('#mailbox-list'))
            document.querySelector('.avatar-mini')?.classList.add('has-news');
        }
      }
      liveLast = v;
    } catch {}
  }
  liveTimer = setTimeout(pollLive, 3000);
}
const siteUpdates =
  typeof BroadcastChannel === 'function' ? new BroadcastChannel('capital-science-updates') : null;
siteUpdates?.addEventListener('message', (event) => {
  if (event.data?.type !== 'content-updated') return;
  libraryFresh = false;
  refreshSiteData();
});
window.addEventListener('storage', (event) => {
  if (event.key === 'cs-site-updated') refreshSiteData();
});
// Coming back to the tab only asks the cheap change counters; the site data is downloaded
// and parsed again only when the counter says it changed. Re-fetching it on every return was a visible
// stall on slow phones, which hide and show the page on every app switch or screen lock.
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') pollLive();
});

// "Try again" on a page whose data did not load.
document.addEventListener('click', async (event) => {
  const button = event.target.closest('[data-reload]');
  if (!button) return;
  button.disabled = true;
  await firstSite();
  render();
  refreshSiteData();
});
addEventListener('online', () => refreshSiteData());

export { cachedSite, firstSite, openLibrary, pollLive, refreshSiteData };
