import { toast } from '/dash/core.js';

// ---------- Install as an app ----------
// Chrome, Edge and Android hand us an install prompt. Safari, Firefox and iPhone browsers do not, so there the
// button explains the steps for that device. Nothing is shown inside the installed app itself.
let installPrompt = null;
const installed = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
const ua = navigator.userAgent;
const isIOS = /iPad|iPhone|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
const installSteps = () => {
  if (isIOS)
    return [
      'دوس على زرار المشاركة في المتصفح (مربع طالع منه سهم).',
      'اختار «إضافة إلى الشاشة الرئيسية» (Add to Home Screen).',
      'دوس «إضافة»، وهتلاقي الداشبورد وسط التطبيقات.',
    ];
  if (/Android/.test(ua))
    return [
      'افتح قايمة المتصفح (⋮).',
      'اختار «تثبيت التطبيق» أو «إضافة إلى الشاشة الرئيسية».',
      'أكّد، وهتلاقي الداشبورد وسط التطبيقات.',
    ];
  if (/Macintosh/.test(ua) && /Safari/.test(ua) && !/Chrome|Chromium|Edg/.test(ua))
    return [
      'من شريط القوايم فوق افتح File (ملف).',
      'اختار «Add to Dock» (إضافة إلى Dock).',
      'دوس Add، وهتفتح من الـ Dock زي أي تطبيق.',
    ];
  if (/Firefox/.test(ua))
    return [
      'Firefox مش بيسطّب المواقع كتطبيقات على كل الأجهزة.',
      'افتح نفس الصفحة في Chrome أو Edge.',
      'دوس «ثبّت الداشبورد» من هناك.',
    ];
  return [
    'دوس علامة التثبيت في آخر شريط العنوان.',
    'لو مش ظاهرة، افتح قايمة المتصفح واختار «تثبيت» (Install).',
    'أكّد، وهتفتح في شباك لوحدها.',
  ];
};
const installButton = () =>
  `<button class="admin-pass-open admin-install" type="button" ${installed() ? 'hidden' : ''}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 4v10m0 0 4-4m-4 4-4-4"/><path d="M5 15v3a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-3"/></svg>ثبّت الداشبورد</button>`;
const hideInstall = () => document.querySelectorAll('.admin-install').forEach((b) => (b.hidden = true));
function installHelp() {
  document.querySelector('#install-dialog')?.remove();
  document.body.insertAdjacentHTML(
    'beforeend',
    `<dialog class="admin-dialog" id="install-dialog" aria-labelledby="install-title"><form method="dialog" class="admin-form"><h2 id="install-title">ثبّت الداشبورد على جهازك</h2><ol class="install-steps">${installSteps()
      .map((step) => `<li>${step}</li>`)
      .join('')}</ol><button class="button primary">تمام</button></form></dialog>`,
  );
  const dialog = document.querySelector('#install-dialog');
  dialog.addEventListener('close', () => dialog.remove());
  dialog.showModal();
}
addEventListener('beforeinstallprompt', (event) => {
  event.preventDefault();
  installPrompt = event;
});
addEventListener('appinstalled', () => {
  installPrompt = null;
  hideInstall();
  toast('الداشبورد اتثبتت على جهازك.');
});
document.addEventListener('click', async (event) => {
  if (!event.target.closest?.('.admin-install')) return;
  if (!installPrompt) return installHelp();
  const prompt = installPrompt;
  installPrompt = null; // the browser accepts each prompt once
  await prompt.prompt();
});
if ('serviceWorker' in navigator)
  navigator.serviceWorker.register('/admin-sw.js', { scope: '/admin' }).catch(() => {});

export { installButton, installed };
