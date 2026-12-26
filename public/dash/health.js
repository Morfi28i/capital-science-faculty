// The site's health: problems students reported, errors their browsers hit, and copies of the content.
import { dhikrStrip } from '/adhkar.js';
import { app, esc, labels, publishSiteUpdate, req, toast } from '/dash/core.js';
import { sidebar, wireShell } from '/dash/shell.js';

const when = (iso) =>
  iso ? new Date(iso).toLocaleString('ar-EG', { dateStyle: 'medium', timeStyle: 'short' }) : '';
const count = (n) => Number(n || 0).toLocaleString('ar-EG');
let showClosed = false;

function reportRow(r) {
  const details = [
    r.page && `الصفحة <bdi dir="ltr">${esc(r.page)}</bdi>`,
    r.device && `<bdi dir="ltr">${esc(r.device)}</bdi>`,
    r.where && `<bdi dir="ltr">${esc(r.where)}</bdi>`,
    r.count > 1 && `اتكرر ${count(r.count)} مرة`,
    esc(when(r.at)),
  ];
  return `<li class="health-row${r.open ? '' : ' closed'}"><div><b dir="auto">${esc(r.message)}</b>${r.contact ? `<span class="health-contact">للرد: <bdi dir="ltr">${esc(r.contact)}</bdi></span>` : ''}<small>${details.filter(Boolean).join(' · ')}</small></div><button class="button ghost" type="button" data-report-id="${esc(r.id)}" data-open="${!r.open}">${r.open ? 'اتحلت' : 'افتحها تاني'}</button></li>`;
}
function reportBox(title, empty, rows) {
  const open = rows.filter((r) => r.open),
    shown = showClosed ? rows : open;
  return `<section class="admin-box"><h2>${title}${open.length ? ` <span class="health-count">${count(open.length)}</span>` : ''}</h2>${shown.length ? `<ul class="health-list">${shown.map(reportRow).join('')}</ul>` : `<p class="admin-muted">${empty}</p>`}</section>`;
}
export async function healthDashboard() {
  app.innerHTML = `<div class="admin-layout">${sidebar()}<main class="admin-main">${dhikrStrip()}<div class="admin-head"><div><h1>${labels.health}</h1></div><button class="button ghost" id="logout">خروج</button></div><div id="health-reports" aria-live="polite"><p class="admin-muted">بنحمّل…</p></div><section class="admin-box"><h2>نسخ المحتوى</h2><p class="admin-muted">قبل أول تعديل في كل يوم، الموقع بيحفظ نسخة من الجروبات والروابط. لو مسحت حاجة بالغلط، رجّع نسخة من هنا.</p><div class="health-copies" id="health-copies"><p class="admin-muted">بنحمّل…</p></div><div class="sa-buttons"><button class="button ghost" type="button" id="health-backup">نزّل نسخة على جهازك</button></div></section></main></div>`;
  wireShell();
  drawReports();
  drawCopies();
  document.querySelector('#health-backup').onclick = async (event) => {
    const button = event.currentTarget;
    button.disabled = true;
    try {
      const data = await req('/api/admin/backup'),
        link = document.createElement('a');
      link.href = URL.createObjectURL(
        new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }),
      );
      link.download = `capital-science-${data.savedAt.slice(0, 10)}.json`;
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 10_000);
      toast('النسخة نزلت');
    } catch (error) {
      toast(error.message);
    }
    button.disabled = false;
  };
}
async function drawReports() {
  const box = document.querySelector('#health-reports');
  try {
    const { reports } = await req('/api/admin/reports');
    if (!box.isConnected) return;
    const closed = reports.filter((r) => !r.open).length;
    box.innerHTML = `${reportBox(
      'مشاكل بلّغ عنها الطلبة',
      'مفيش بلاغات مفتوحة.',
      reports.filter((r) => r.kind === 'issue'),
    )}${reportBox(
      'أخطاء ظهرت عند الزوار',
      'مفيش أخطاء مفتوحة.',
      reports.filter((r) => r.kind === 'error'),
    )}${closed ? `<button class="button ghost health-toggle" type="button">${showClosed ? 'اخفي اللي اتحل' : `اعرض اللي اتحل (${count(closed)})`}</button>` : ''}`;
    box.querySelector('.health-toggle')?.addEventListener('click', () => {
      showClosed = !showClosed;
      drawReports();
    });
    box.querySelectorAll('[data-report-id]').forEach((button) => {
      button.onclick = async () => {
        button.disabled = true;
        try {
          await req(`/api/admin/reports/${encodeURIComponent(button.dataset.reportId)}`, {
            method: 'POST',
            body: JSON.stringify({ open: button.dataset.open === 'true' }),
          });
          drawReports();
        } catch (error) {
          button.disabled = false;
          toast(error.message);
        }
      };
    });
  } catch (error) {
    failed(box, error, drawReports);
  }
}
async function drawCopies() {
  const box = document.querySelector('#health-copies');
  try {
    const { copies } = await req('/api/admin/copies');
    if (!box.isConnected) return;
    box.innerHTML = copies.length
      ? `<ul class="health-list">${copies.map((c) => `<li class="health-row"><div><b>${esc(when(c.savedAt))}</b><small>${count(c.items)} عنصر${c.id.startsWith('before-') ? ' · اتحفظت قبل استرجاع' : ''}</small></div><button class="button ghost" type="button" data-copy="${esc(c.id)}">رجّعها</button></li>`).join('')}</ul>`
      : '<p class="admin-muted">لسه مفيش نسخ. أول نسخة هتتحفظ مع أول تعديل.</p>';
    box.querySelectorAll('[data-copy]').forEach((button) => (button.onclick = () => confirmRestore(button)));
  } catch (error) {
    failed(box, error, drawCopies);
  }
}
// The first press asks, the second one restores; the question goes away by itself.
function confirmRestore(button) {
  if (!button.classList.contains('sure')) {
    button.classList.add('sure');
    button.textContent = 'متأكد؟ دوس تاني';
    setTimeout(() => {
      button.classList.remove('sure');
      button.textContent = 'رجّعها';
    }, 5000);
    return;
  }
  button.disabled = true;
  req('/api/admin/copies/restore', { method: 'POST', body: JSON.stringify({ id: button.dataset.copy }) })
    .then(() => {
      toast('النسخة رجعت، واللي كان قبلها اتحفظ');
      publishSiteUpdate();
      drawCopies();
    })
    .catch((error) => {
      button.disabled = false;
      toast(error.message);
    });
}
function failed(box, error, retry) {
  if (!box?.isConnected) return;
  box.innerHTML = `<p role="alert">${esc(error.message || 'حصلت مشكلة')}</p><button class="button ghost" type="button">حاول تاني</button>`;
  box.querySelector('button').onclick = retry;
}
