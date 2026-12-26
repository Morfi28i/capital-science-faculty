import {
  L,
  POLL_MS,
  api,
  ctx,
  currentView,
  esc,
  icon,
  jobs,
  pollTimer,
  root,
  setCurrentView,
  setJobs,
  setPollTimer,
  setWasRunning,
  wasRunning,
} from '/squeeze/core.js';
import { panel, say, setStep } from '/squeeze/page.js';
import { openJob } from '/squeeze/viewer.js';

// ---------- History and progress ----------
const statusLabel = (j) =>
  j.status === 'done'
    ? L('جاهزة', 'Ready')
    : j.status === 'failed'
      ? L('معملتش', 'Failed')
      : j.waiting === 'daily'
        ? L(
            'في الطابور: الحد اليومي خلص، هتتعمل أول ما يرجع',
            'In the queue: today’s quota is used, it runs when it returns',
          )
        : j.waiting === 'busy'
          ? L('في الطابور: الخدمة زحمة', 'In the queue: the service is busy')
          : j.status === 'working'
            ? j.progress
              ? L(
                  `بنرسم السلايد ${j.progress.done} من ${j.progress.total}…`,
                  `Drawing slide ${j.progress.done} of ${j.progress.total}…`,
                )
              : L('بنعملها دلوقتي…', 'Making it now…')
            : L('في الطابور', 'In the queue');
const failReason = (code) =>
  ({
    notlecture: L('الملف ده مش شكله محاضرة.', 'This does not look like study material.'),
    toolong: L(
      'الملف أطول من اللي الموديلات المتاحة تستحمله.',
      'This file is too long for the available models.',
    ),
    unreadable: L('مقدرناش نقرا الملف.', 'We could not read this file.'),
    blocked: L('الخدمة متوقفة شوية.', 'The service is paused for now.'),
  })[code] ||
  L('حصلت مشكلة. جرّب تاني، ومش هتتحسب عليك.', 'Something went wrong. Try again; it will not count.');
async function refreshJobs(openId) {
  clearTimeout(pollTimer);
  if (!root?.isConnected) return;
  try {
    // Tells the server the student is watching, so it sends no notice for a result they can already see.
    setJobs((await api(document.visibilityState === 'visible' ? '/jobs?here=1' : '/jobs')).jobs);
  } catch {
    setPollTimer(setTimeout(refreshJobs, POLL_MS * 2));
    return;
  }
  drawHistory();
  const running = jobs.some((j) => ['queued', 'working'].includes(j.status));
  if (!running && (wasRunning || openId)) {
    say('');
    const last = jobs[0];
    setStep(last?.status === 'done' ? 3 : -1);
    if (last?.status === 'done') setTimeout(() => setStep(-1), 2500);
  } else if (running) setStep(2);
  setWasRunning(running);
  if (openId && jobs.find((j) => j.id === openId)?.status === 'done') openJob(openId);
  if (running) {
    const waiting = jobs.find((j) => j.id === (openId || currentView?.wanted));
    if (waiting && ['queued', 'working'].includes(waiting.status))
      setCurrentView({ ...currentView, wanted: waiting.id });
    setPollTimer(setTimeout(() => refreshJobs(), POLL_MS));
  } else if (currentView?.wanted && !currentView.job) {
    const wanted = jobs.find((j) => j.id === currentView.wanted);
    if (wanted?.status === 'done') openJob(wanted.id);
    setCurrentView({ ...currentView, wanted: null });
  }
}
function drawHistory() {
  const box = panel()?.querySelector('#slides-history');
  if (!box) return;
  box.innerHTML = jobs.length
    ? `<h2>${L('سلايداتي', 'My slides')}</h2><p class="slides-small">${L('متسجلة على حسابك، وتقدر تفتحها من أي جهاز. الملف الأصلي مش بيتحفظ.', 'Saved to your account, ready on any device. The original file is not kept.')}</p><ul>${jobs
        .map(
          (j) =>
            `<li class="slides-job is-${esc(j.status)}"><span class="job-mark">${['queued', 'working'].includes(j.status) ? '<span class="spinner"></span>' : icon(j.status === 'done' ? 'check' : 'file')}</span><span class="job-text"><b>${esc(j.title || j.name)}</b><small>${esc(statusLabel(j))}${j.status === 'failed' ? ` · ${esc(failReason(j.error))}` : ''}${j.createdAt ? ` · ${esc(new Date(j.createdAt).toLocaleDateString(ctx.lang() === 'ar' ? 'ar-EG' : 'en-GB'))}` : ''}</small></span>${j.status === 'done' ? `<button class="button ghost" data-open="${esc(j.id)}">${L('افتح', 'Open')}</button>` : ''}${['done', 'failed'].includes(j.status) ? `<button class="link-btn" data-remove="${esc(j.id)}" aria-label="${L('امسح', 'Remove')}: ${esc(j.title || j.name)}">${L('امسح', 'Remove')}</button>` : ''}</li>`,
        )
        .join('')}</ul>`
    : '';
  box.querySelectorAll('[data-open]').forEach((b) => (b.onclick = () => openJob(b.dataset.open)));
  box.querySelectorAll('[data-remove]').forEach(
    (b) =>
      (b.onclick = async () => {
        if (!confirm(L('تمسحها من حسابك؟', 'Remove this from your account?'))) return;
        b.disabled = true;
        try {
          await api(`/jobs/${encodeURIComponent(b.dataset.remove)}/remove`, { method: 'POST', body: {} });
          if (currentView?.job?.id === b.dataset.remove) {
            setCurrentView(null);
            panel().querySelector('#slides-viewer').innerHTML = '';
          }
          await refreshJobs();
        } catch {
          say(L('مقدرناش نمسحها. جرّب تاني.', 'It could not be removed. Try again.'), true);
          b.disabled = false;
        }
      }),
  );
}

export { refreshJobs };
