const auth = () => import('/firebase-auth.js');
// The Vercel proxy cannot carry a large file, so on the live site the PDF goes straight to the API host.
const uploadBase = () =>
  location.hostname.endsWith('vercel.app') ? 'https://capital-science-faculty.onrender.com' : '';
const POLL_MS = 4000;
const MAX_READ_BYTES = 1024 * 1024 * 1024; // pdf.js reads a local file in ranges, so even a big one stays light
const MIN_TEXT_CHARS = 300;
let ctx;
let root;
let status;
let jobs;
let pollTimer;
let currentView;
let busyUpload;
let wasRunning;
const L = (ar, en) => (ctx.lang() === 'ar' ? ar : en);
const icon = (...a) => ctx.icon(...a);
const esc = (v) => ctx.esc(v);

const consentCopy = () => ({
  title: L(
    'لخصها تجيب عرقها: عايز تحوّل محاضراتك لسلايدز؟',
    'Squeeze It Dry: want to turn your lectures into slides?',
  ),
  body: L(
    'عشان نعملها، محتوى الملف اللي هتبعته بيتبعت لخدمات ذكاء اصطناعي مجانية (زي Gemini من جوجل وغيرها). مش بناخد أي أكسس لأكونتك، ومش بنشوف إيميلك ولا Drive بتاعك.',
    'To do this, the content of your file goes to free AI services (such as Google’s Gemini and others). We take no access to your account, and we never see your email or Drive.',
  ),
  small: L(
    'ابعت محاضرات بس: الخدمات دي ممكن تستخدم الملفات لتحسين خدماتها، وموظفين عندها ممكن يقروها، فمتبعتش أي حاجة شخصية. لازم تكون عندك 18 سنة أو أكتر.',
    'Send lectures only: these services may use files to improve their products and their staff may read them, so send nothing personal. You must be 18 or older.',
  ),
  yes: L('موافق', 'I agree'),
  no: L('مش دلوقتي', 'Not now'),
});
const consentInner = () => {
  const c = consentCopy();
  return `<h2>${c.title}</h2><p>${c.body}</p><p class="slides-small">${c.small}</p><div class="slides-actions"><button class="button primary" data-consent="yes">${c.yes} ${icon('check')}</button><button class="button ghost" data-consent="no">${c.no}</button></div>`;
};
async function api(path, options = {}) {
  const { slidesRequest } = await auth();
  return slidesRequest(path, options);
}
async function saveConsent(choice) {
  const result = await api('/consent', { method: 'POST', body: { choice } });
  if (status) status.consent = result.slidesConsent;
  return result.slidesConsent;
}
const loadScript = (src, ready) =>
  (ready() && Promise.resolve()) ||
  new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = src;
    s.onload = resolve;
    s.onerror = reject;
    document.head.append(s);
  });
export function setCtx(value) {
  ctx = value;
}
export function setStatus(value) {
  status = value;
}
export function setCurrentView(value) {
  currentView = value;
}
export function setBusyUpload(value) {
  busyUpload = value;
}
export function setRoot(value) {
  root = value;
}
export function setWasRunning(value) {
  wasRunning = value;
}
export function setPollTimer(value) {
  pollTimer = value;
}
export function setJobs(value) {
  jobs = value;
}

export {
  L,
  MAX_READ_BYTES,
  MIN_TEXT_CHARS,
  POLL_MS,
  api,
  auth,
  busyUpload,
  consentInner,
  ctx,
  currentView,
  esc,
  icon,
  jobs,
  loadScript,
  pollTimer,
  root,
  saveConsent,
  status,
  uploadBase,
  wasRunning,
};
