import { setThemeOverride, themeOverride } from '/site/state.js';

function getProfile() {
  try {
    const p = JSON.parse(localStorage.getItem('cs-profile') || 'null');
    return localStorage.getItem('cs-registered') === '1' && p?.name && (p?.email || p?.phone) && p?.gender
      ? p
      : null;
  } catch {
    return null;
  }
}
function profileCookieValue(p) {
  return { registered: true, id: String(p.id || '') };
}
function saveProfile(p) {
  localStorage.setItem('cs-profile', JSON.stringify(p));
  localStorage.setItem('cs-registered', '1');
  const cookie = encodeURIComponent(JSON.stringify(profileCookieValue(p)));
  document.cookie = `cs_profile=${cookie}; path=/; max-age=31536000; samesite=lax${location.protocol === 'https:' ? '; secure' : ''}`;
  verifyProfilePersistence();
}
function clearProfile() {
  localStorage.removeItem('cs-profile');
  localStorage.removeItem('cs-registered');
  document.cookie = 'cs_profile=; path=/; max-age=0; samesite=lax';
  sessionStorage.setItem('cs-guest', '1');
  verifyProfilePersistence();
}
// Visitors coming from the old Render address carry their browser data in the URL fragment (never sent
// to a server). Preferences are kept; a Firebase account's profile is not restored without its sign-in
// session, so instead its email pre-fills a one-time "sign in again" step.
function importMovedData() {
  const match = location.hash.match(/^#cs-move=([A-Za-z0-9_-]+)$/);
  if (!match) return;
  history.replaceState(null, '', location.pathname + location.search);
  try {
    const bytes = Uint8Array.from(atob(match[1].replace(/-/g, '+').replace(/_/g, '/')), (c) =>
      c.charCodeAt(0),
    );
    const data = JSON.parse(new TextDecoder().decode(bytes));
    for (const key of ['cs-theme', 'cs-lang', 'cs-onboarding-version'])
      if (typeof data[key] === 'string' && localStorage.getItem(key) === null)
        localStorage.setItem(key, data[key]);
    const profile = JSON.parse(data['cs-profile'] || 'null');
    if (profile?.email && !getProfile()) localStorage.setItem('cs-returning-email', String(profile.email));
  } catch {}
}
async function resetOldProfileSession() {
  const version = '2';
  if (localStorage.getItem('cs-onboarding-version') === version) return;
  // A brand-new visitor has nothing to reset, so the sign-in library is not loaded for them.
  const older = ['cs-profile', 'cs-registered', 'cs-onboarding-version'].some((key) =>
    localStorage.getItem(key),
  );
  localStorage.removeItem('cs-profile');
  localStorage.removeItem('cs-registered');
  sessionStorage.removeItem('cs-guest');
  document.cookie = 'cs_profile=; path=/; max-age=0; samesite=lax';
  localStorage.setItem('cs-onboarding-version', version);
  if (!older) return;
  try {
    const auth = await import('/firebase-auth.js');
    await auth.signOutFirebase();
  } catch {}
}
const systemDark = () => matchMedia('(prefers-color-scheme: dark)').matches;
const renderedTheme = () => themeOverride || (systemDark() ? 'dark' : 'light');
function applyTheme() {
  if (themeOverride) document.documentElement.dataset.theme = themeOverride;
  else delete document.documentElement.dataset.theme;
}
function toggleTheme() {
  // Pick the opposite of what is on screen; if that equals the system preference, return to "system".
  const target = renderedTheme() === 'dark' ? 'light' : 'dark';
  setThemeOverride(target === (systemDark() ? 'dark' : 'light') ? '' : target);
  try {
    if (themeOverride) localStorage.setItem('cs-theme', themeOverride);
    else localStorage.removeItem('cs-theme');
  } catch {}
  applyTheme();
}
function verifyProfilePersistence() {
  try {
    const profile = getProfile();
    if (!profile) {
      document.cookie = 'cs_profile=; path=/; max-age=0; samesite=lax';
      document.documentElement.dataset.profilePersistence = 'guest-no-cookie';
      return;
    }
    const raw = document.cookie
      .split('; ')
      .find((x) => x.startsWith('cs_profile='))
      ?.slice('cs_profile='.length);
    const saved = raw ? JSON.parse(decodeURIComponent(raw)) : null;
    document.documentElement.dataset.profilePersistence =
      saved?.registered === true ? 'verified' : 'incomplete';
  } catch {
    document.cookie = 'cs_profile=; path=/; max-age=0; samesite=lax';
    document.documentElement.dataset.profilePersistence = 'guest-no-cookie';
  }
}

export {
  applyTheme,
  clearProfile,
  getProfile,
  importMovedData,
  renderedTheme,
  resetOldProfileSession,
  saveProfile,
  toggleTheme,
  verifyProfilePersistence,
};
