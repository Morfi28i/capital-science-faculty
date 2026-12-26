// "Report a problem", the offline notice, and the anonymous error counter.
import { currentPath } from '/site/router.js';
import { lang } from '/site/state.js';
import { esc, icon, showToast } from '/site/ui.js';

const L = (ar, en) => (lang === 'ar' ? ar : en);
// Only the kind of device, the browser and the window size: enough to reproduce a problem, not to know a person.
function deviceName() {
  const ua = navigator.userAgent,
    system =
      (/Android/.test(ua) && 'Android') ||
      (/iPhone|iPad/.test(ua) && 'iOS') ||
      (/Windows/.test(ua) && 'Windows') ||
      (/Mac OS/.test(ua) && 'Mac') ||
      (/Linux/.test(ua) && 'Linux') ||
      '?',
    browser =
      (/Edg\//.test(ua) && 'Edge') ||
      (/SamsungBrowser/.test(ua) && 'Samsung') ||
      (/Firefox|FxiOS/.test(ua) && 'Firefox') ||
      (/Chrome|CriOS/.test(ua) && 'Chrome') ||
      (/Safari/.test(ua) && 'Safari') ||
      '?';
  return `${system} · ${browser} · ${innerWidth}×${innerHeight} · ${lang}`;
}
async function send(data) {
  const response = await fetch('/api/report', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ...data, page: currentPath(), device: deviceName() }),
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) throw Object.assign(new Error(result.error || ''), { status: response.status });
}
export function openReport() {
  document.querySelector('.report-dialog')?.remove();
  const dialog = document.createElement('dialog');
  dialog.className = 'report-dialog';
  dialog.setAttribute('aria-labelledby', 'report-title');
  dialog.innerHTML = `<form novalidate><button class="icon-btn report-close" type="button" aria-label="${L('إغلاق', 'Close')}">${icon('close')}</button><h2 id="report-title">${L('بلّغ عن مشكلة', 'Report a problem')}</h2><p>${L('لينك مش شغال، ملف ناقص، أو حاجة شكلها غلط؟ اكتبها هنا وهتوصل لمطور الموقع.', 'A broken link, a missing file, or something that looks wrong? Write it here and it reaches the developer.')}</p><label>${L('إيه اللي حصل؟', 'What happened?')}<textarea name="message" rows="4" maxlength="1500" required aria-describedby="report-error"></textarea></label><label>${L('إيميلك أو رقمك لو عايز رد (اختياري)', 'Your email or number if you want a reply (optional)')}<input name="contact" maxlength="120" autocomplete="email"></label><p class="report-note">${L('هيتبعت معاها', 'Sent with it')}: <span dir="ltr">${esc(currentPath())} · ${esc(deviceName())}</span></p><p class="report-error" id="report-error" role="alert"></p><button class="button primary" type="submit">${L('ابعت البلاغ', 'Send report')}</button></form>`;
  document.body.append(dialog);
  const form = dialog.querySelector('form'),
    error = dialog.querySelector('.report-error'),
    button = form.querySelector('[type="submit"]');
  dialog.querySelector('.report-close').onclick = () => dialog.close();
  // A tap on the dimmed page closes it, unless something is already written.
  dialog.onclick = (event) => {
    if (event.target === dialog && !form.elements.message.value.trim()) dialog.close();
  };
  dialog.onclose = () => dialog.remove();
  form.onsubmit = async (event) => {
    event.preventDefault();
    if (button.disabled) return;
    error.textContent = '';
    const message = form.elements.message.value.trim();
    if (message.length < 5) {
      error.textContent = L('اكتب المشكلة في كلمتين على الأقل.', 'Describe the problem in a few words.');
      form.elements.message.focus();
      return;
    }
    button.disabled = true;
    button.textContent = L('بيتبعت…', 'Sending…');
    try {
      await send({ kind: 'issue', message, contact: form.elements.contact.value.trim() });
      dialog.close();
      showToast(L('البلاغ وصل، شكرًا ليك.', 'Report received. Thank you.'));
    } catch (failure) {
      error.textContent =
        failure.status === 429
          ? L(
              'بلاغات كتير في وقت قصير. استنى شوية وجرّب تاني.',
              'Too many reports in a short time. Wait a little and try again.',
            )
          : L(
              'البلاغ متبعتش. اتأكد من النت وجرّب تاني، كلامك لسه مكتوب.',
              'The report was not sent. Check your connection and try again; your text is still here.',
            );
      button.disabled = false;
      button.textContent = L('ابعت البلاغ', 'Send report');
    }
  };
  dialog.showModal();
  form.elements.message.focus();
}
// Pages are rebuilt on every navigation, so one listener on the document covers every "report" button.
document.addEventListener('click', (event) => {
  if (event.target.closest('[data-report]')) openReport();
});

// ---------- Offline notice ----------
function connectionChanged() {
  document.querySelector('.offline-bar')?.remove();
  if (navigator.onLine) return;
  const bar = document.createElement('div');
  bar.className = 'offline-bar';
  bar.setAttribute('role', 'status');
  bar.textContent = L(
    'مفيش نت دلوقتي. اللي قدامك آخر نسخة محفوظة، وهتتحدث لوحدها لما النت يرجع.',
    'You are offline. This is the last saved copy; it updates by itself when the connection returns.',
  );
  document.body.append(bar);
}
addEventListener('online', connectionChanged);
addEventListener('offline', connectionChanged);
connectionChanged();

// ---------- Errors on visitors' devices ----------
// At most three per visit, each once, and only errors from the site's own files (not browser extensions).
const seen = new Set();
function reportError(error, file = '') {
  const message = String(error?.message || error || ''),
    frame =
      String(error?.stack || '')
        .split('\n')
        .find((row) => row.includes(location.origin)) || file;
  if (!frame.includes(location.origin) || !navigator.onLine || seen.size >= 3 || seen.has(message)) return;
  // A network drop is not a fault in the site.
  if (/Failed to fetch|NetworkError|Load failed|dynamically imported/i.test(message)) return;
  seen.add(message);
  send({ kind: 'error', message, where: frame.trim().replaceAll(location.origin, '') }).catch(() => {});
}
addEventListener('error', (event) => {
  if (event.error) reportError(event.error, `${event.filename}:${event.lineno}`);
});
addEventListener('unhandledrejection', (event) => reportError(event.reason));

// Shown when the site data could not be loaded at all and there is no saved copy either.
export const loadFailedHtml = () =>
  `<div class="empty-state load-failed" role="alert">${icon('alert')}<h2>${L('البيانات متحملتش', 'The page data did not load')}</h2><p>${L('اتأكد من النت وجرّب تاني.', 'Check your connection and try again.')}</p><div class="load-failed-actions"><button class="button primary" type="button" data-reload>${L('حاول تاني', 'Try again')}</button><button class="button ghost" type="button" data-report>${L('بلّغ عن مشكلة', 'Report a problem')}</button></div></div>`;
