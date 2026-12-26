import { dhikrStrip } from '/adhkar.js';
import { app, esc, labels, livePill, onLive, req, startLive, toast } from '/dash/core.js';

import { sidebar, wireShell } from '/dash/shell.js';

// ---------- Drive sync tab ----------
const gateMessages = {
  invalid_json: 'ملف الكتالوج الناتج مش JSON سليم.',
  invalid_row: 'فيه عناصر ناقصة بيانات أو لينكها مش من Drive.',
  duplicate_id: 'فيه عنصر متكرر بنفس الـ ID.',
  missing_root: 'مجلد سنة من التلاتة مش موجود في الكتالوج.',
  root_mismatch: 'بيانات مجلد سنة اتغيرت (الاسم أو اللينك أو التصنيف).',
  root_order: 'ترتيب السنين اتغير عن المعتمد.',
  unknown_root: 'ظهر مجلد سنة مش من التلاتة المعتمدين.',
  missing_parent: 'فيه عناصر بتشاور على مجلد مش موجود.',
  wrong_category: 'فيه عناصر متحطة تحت سنة تانية أو تحت ملف.',
  unreachable: 'فيه عناصر مش متوصلة بأي مجلد سنة.',
  removed_source: 'رجعت عناصر من مصدر 2025 القديم اللي اتشال.',
  too_many_removals:
    'نص ملفات سنة أو أكتر اختفى مرة واحدة، وده غالبًا عطل في Drive مش حذف حقيقي، فالمزامنة وقفت للأمان.',
  too_many_additions: 'أكتر من 3000 ملف جديد مرة واحدة، فالمزامنة وقفت للأمان.',
  empty_year: 'سنة رجعت فاضية من Drive، غالبًا Drive مردّش وقتها.',
};
const statusLabels = {
  success: 'نجح',
  failure: 'فشل',
  paused: 'اتخطى (موقوف مؤقتًا)',
  skipped: 'اتخطى',
};
const when = (iso) =>
  iso
    ? new Date(iso).toLocaleString('ar-EG', {
        dateStyle: 'medium',
        timeStyle: 'short',
      })
    : '—';
const triggerLabels = {
  schedule: 'تلقائي',
  workflow_dispatch: 'يدوي من GitHub',
  dashboard: 'من اللوحة',
};
const kindLabel = (type) => (type === 'folder' ? 'مجلد' : 'ملف');
function syncItems(run, bucket) {
  return Object.entries(run?.years || {}).flatMap(([category, year]) =>
    (year[bucket] || []).map((item) => ({ ...item, category })),
  );
}
function itemRows(items, extra = () => '') {
  return (
    items
      .map(
        (x) =>
          `<div class="admin-row"><span>${esc(x.title || x.note || x.id)}<small>${esc(x.category ? `${x.category} · ` : '')}${esc(x.note || '')}${extra(x)}</small></span>${x.type ? `<small class="admin-muted">${kindLabel(x.type)}</small>` : ''}</div>`,
      )
      .join('') || '<p class="admin-muted">لا يوجد.</p>'
  );
}
const githubErrors = {
  not_connected: 'زرار التشغيل لسه مش متربط بـ GitHub. اربطه من خانة "ربط GitHub".',
  bad_format: 'ده مش شكل توكن GitHub. التوكن بيبدأ بـ github_pat_',
  github_401:
    'GitHub مش عارف التوكن ده: يا اتنسخ ناقص، يا انتهت صلاحيته، يا اتلغى. اعمل واحد جديد وانسخه من زرار النسخ.',
  github_403: 'التوكن مش معاه صلاحية Actions: Read and write. عدّل صلاحياته من GitHub.',
  github_404: 'التوكن مش شايف المستودع capital-science-faculty. اختاره في Repository access.',
  github_422: 'GitHub رفض الطلب. جرّب تاني بعد دقيقة.',
};
const tokenUrl =
  'https://github.com/settings/personal-access-tokens/new?name=capital-science-sync&description=Run+the+Drive+sync+from+the+dashboard&target_name=Morfi28i&expires_in=366&actions=write';
function githubConnectBox(status) {
  if (status.dispatchSource === 'env')
    return `<section class="admin-box"><h2>ربط GitHub</h2><p>زرار التشغيل متربط عن طريق إعدادات Render.</p></section>`;
  if (status.dispatchConfigured)
    return `<section class="admin-box"><h2>ربط GitHub</h2><div class="admin-row"><span>متربط ✓<small>توكن ينتهي بـ ••••${esc(status.dispatchLast4 || '')}</small></span><button class="delete" id="github-disconnect">فك الربط</button></div></section>`;
  return `<section class="admin-box" id="github-connect"><h2>ربط GitHub</h2>${status.dispatchExpired ? '<p class="login-error" role="alert">التوكن القديم انتهت صلاحيته أو اتلغى من GitHub. المزامنة لسه شغالة لوحدها من غيره.</p>' : ''}<p>الربط ده اختياري: المزامنة بتشتغل لوحدها من غيره. فايدته إن زرار "تشغيل الآن" يبدأ في ساعتها بدل ما يستنى لحد نص ساعة. عشان تربطه:</p><ol class="admin-steps"><li>افتح <a href="${tokenUrl}" target="_blank" rel="noopener">صفحة إنشاء توكن على GitHub</a>.</li><li>في <b>Repository access</b> اختار <b>Only select repositories</b> وبعدين <b>capital-science-faculty</b>.</li><li>في <b>Permissions</b> اتأكد إن <b>Actions</b> = <b>Read and write</b>.</li><li>دوس <b>Generate token</b> وانسخ التوكن (بيبدأ بـ github_pat_).</li><li>الزقه هنا ودوس ربط.</li></ol><form class="admin-form" id="github-token-form"><label class="wide">توكن GitHub<input name="token" type="password" autocomplete="off" spellcheck="false" placeholder="github_pat_…" dir="ltr" required></label><div class="admin-form-actions"><button class="button primary">ربط</button></div></form><p class="admin-muted">التوكن بيتحفظ على السيرفر بس ومبيرجعش للمتصفح، والسيرفر بيتأكد إنه شغال قبل ما يحفظه.</p></section>`;
}
function wireGithubConnect() {
  const form = document.querySelector('#github-token-form');
  if (form)
    form.onsubmit = async (e) => {
      e.preventDefault();
      const button = form.querySelector('button'),
        token = form.elements.token.value.trim();
      button.disabled = true;
      try {
        await req('/api/admin/sync/github-token', {
          method: 'POST',
          body: JSON.stringify({ token }),
        });
        form.reset();
        toast('اتربط ✓ زرار التشغيل بقى شغال من هنا.');
        syncDashboard();
      } catch (error) {
        toast(githubErrors[error.code] || error.message);
        button.disabled = false;
      }
    };
  const disconnect = document.querySelector('#github-disconnect');
  if (disconnect)
    disconnect.onclick = async () => {
      if (!confirm('فك ربط GitHub؟ زرار التشغيل هيرجع يفتح صفحة GitHub بدل ما يشغّل من هنا.')) return;
      try {
        await req('/api/admin/sync/github-token', { method: 'DELETE' });
        toast('اتفك الربط.');
        syncDashboard();
      } catch (error) {
        toast(error.message);
      }
    };
}
async function syncDashboard() {
  app.innerHTML = `<div class="admin-layout">${sidebar()}<main class="admin-main">${dhikrStrip()}<div class="admin-head"><div><span class="section-index">DRIVE SYNC</span><h1>${labels.sync}</h1></div>${livePill}<a class="button ghost" href="/lectures" target="_blank" rel="noopener">صفحة المحاضرات</a><button class="button" id="logout">تسجيل الخروج</button></div><div id="sync-body"><p class="admin-muted">جارٍ التحميل…</p></div></main></div>`;
  wireShell();
  startLive();
  onLive({ sync: drawSync });
  await drawSync();
}
// A one-second clock keeps the countdowns on the sync page moving between live checks.
let syncTicker = 0;
const span = (ms) => {
  if (Number.isNaN(ms)) return '—';
  const t = Math.max(0, Math.round(ms / 1000)),
    h = Math.floor(t / 3600),
    m = Math.floor((t % 3600) / 60),
    sec = t % 60;
  return `${h ? `${h}:` : ''}${String(m).padStart(h ? 2 : 1, '0')}:${String(sec).padStart(2, '0')}`;
};
function tickSync() {
  clearInterval(syncTicker);
  const tick = () => {
    if (!document.querySelector('#sync-body')) return clearInterval(syncTicker);
    document.querySelectorAll('[data-until]').forEach((el) => {
      el.textContent = span(Date.parse(el.dataset.until) - Date.now());
    });
    document.querySelectorAll('[data-since]').forEach((el) => {
      el.textContent = span(Date.now() - Date.parse(el.dataset.since));
    });
    document.querySelectorAll('[data-progress-from]').forEach((el) => {
      const from = Date.parse(el.dataset.progressFrom),
        to = Date.parse(el.dataset.progressTo);
      el.style.setProperty('--p', Math.min(1, Math.max(0, (Date.now() - from) / (to - from))).toFixed(4));
    });
  };
  tick();
  syncTicker = setInterval(tick, 1000);
}
// The big status card at the top of the sync page: what the sync is doing right now.
function syncHero(status) {
  const run = status.latest;
  let state = 'idle',
    title = 'جاهزة',
    detail = status.dispatchConfigured
      ? `التشغيل التلقائي الجاي بعد <b data-until="${esc(status.nextRun || '')}">…</b>`
      : 'بتشتغل لوحدها كل ساعتين لـ ساعتين ونص تقريبًا';
  if (status.runningSince) {
    state = 'running';
    title = 'شغالة دلوقتي';
    detail = `بقالها <b data-since="${esc(status.runningSince)}">…</b> · النتيجة بتظهر هنا لوحدها أول ما تخلص`;
  } else if (status.runRequest) {
    state = 'queued';
    title = 'مستنية تبدأ';
    detail = 'هتبدأ لما GitHub يبص على الطلبات، وده ممكن ياخد كام ساعة';
  } else if (status.paused) {
    state = 'paused';
    title = 'موقوفة مؤقتًا';
    detail = 'مش هتشتغل لوحدها لحد ما تستأنفها.';
  } else if (run?.status === 'failure') {
    state = 'failed';
    title = 'آخر تشغيل فشل';
  }
  const from = status.lastSyncAt || run?.finishedAt;
  return `<section class="sync-hero sync-${state}"><div class="sync-orb" aria-hidden="true"><span></span><span></span><span></span><i ${from && status.nextRun ? `data-progress-from="${esc(from)}" data-progress-to="${esc(status.nextRun)}"` : ''}></i></div><div><span class="section-index">الحالة الآن</span><h2>${title}</h2><p>${detail}</p></div>${livePill}</section>`;
}
async function drawSync() {
  if (!document.querySelector('#sync-body')) return;
  let status;
  try {
    status = await req('/api/admin/sync/status');
  } catch (error) {
    document.querySelector('#sync-body').innerHTML = `<p class="storage-status">${esc(error.message)}</p>`;
    return;
  }
  const run = status.latest,
    totals = run?.totals || {};
  const warnings = [
    !status.firebaseConfigured && 'Firebase مش متوصل، فمفيش سجل للتشغيلات ولا إيقاف مؤقت.',
  ].filter(Boolean);
  const gates = (run?.gates || [])
    .map(
      (g) =>
        `<li><b>${esc(gateMessages[g.code] || g.message)}</b>${g.details?.length ? `<small class="admin-muted"> · ${esc(g.details.slice(0, 3).join('، '))}</small>` : ''}</li>`,
    )
    .join('');
  const stale = syncItems(run, 'stale');
  document.querySelector('#sync-body').innerHTML =
    `${syncHero(status)}${warnings.map((w) => `<p class="storage-status">${esc(w)}</p>`).join('')}
  <section class="admin-box"><div class="admin-toolbar"><h2>آخر تشغيل</h2>${status.paused ? '<span class="storage-status">المزامنة موقوفة مؤقتًا</span>' : ''}</div>
  ${
    run
      ? `<div class="admin-row"><span>${esc(statusLabels[run.status] || run.status)} · ${run.mode === 'dry-run' ? 'تجربة (من غير حفظ)' : 'حقيقي'}<small>${esc(when(run.finishedAt || run.receivedAt))} · ${esc(triggerLabels[run.trigger] || run.trigger)} · ${run.durationSec ? `${Math.round(run.durationSec / 60)} دقيقة` : ''}${run.commit ? ` · commit ${esc(run.commit.slice(0, 7))}` : run.changed ? ' · فيه تغييرات' : ' · مفيش تغييرات'}</small></span>${run.runUrl ? `<a class="button ghost" href="${esc(run.runUrl)}" target="_blank" rel="noopener">تفاصيل على GitHub</a>` : ''}</div>`
      : '<p class="admin-muted">لسه مفيش أي تشغيل وصل تقريره.</p>'
  }
  <p class="admin-muted">آخر تحديث ناجح: ${esc(when(status.lastSyncAt))} · التحديث التلقائي الجاي: ${status.dispatchConfigured ? `حوالي ${esc(when(status.nextRun))} (${esc(status.schedule || 'كل ساعتين تقريبًا')}، الموقع بيشغّلها لوحده)` : `حوالي ${esc(when(status.nextRun))}، وممكن تتأخر نص ساعة (GitHub بيشغّلها لوحده)`}</p>
  <section class="stats" aria-label="أرقام آخر تشغيل">${[
    [totals.added, 'اتضاف'],
    [totals.removed, 'اتشال'],
    [(totals.moved || 0) + (totals.renamed || 0), 'اتنقل أو اتغير اسمه'],
    [totals.stale, 'مجلد فشلت قراءته'],
  ]
    .map(
      ([n, label]) =>
        `<div class="stat"><b>${Number(n || 0).toLocaleString('ar-EG')}</b><span>${label}</span></div>`,
    )
    .join('')}</section>
  ${gates ? `<div class="storage-status"><b>المزامنة وقفت للأمان ومحفظتش حاجة:</b><ul>${gates}</ul></div>` : ''}
  ${
    status.runRequest
      ? `<div class="storage-status" data-persistent="true"><b>فيه طلب تشغيل ${status.runRequest.dryRun ? 'تجربة' : 'حقيقي'} مستني.</b> هيبدأ لما GitHub يبص على الطلبات، وده ممكن ياخد كام ساعة. لو عايزه يبدأ فورًا اربط GitHub من تحت. <button class="button ghost" id="sync-cancel" type="button">إلغاء الطلب</button></div>`
      : ''
  }
  <div class="admin-form-actions"><button class="button primary" id="sync-run">تشغيل الآن</button><button class="button ghost" id="sync-dry">تجربة (Dry-run)</button><button class="button ghost" id="sync-pause">${status.paused ? 'استئناف المزامنة' : 'إيقاف مؤقت'}</button></div></section>
  ${githubConnectBox(status)}
  <section class="admin-box"><h2>أحدث الإضافات</h2><div class="admin-list">${itemRows(syncItems(run, 'added'))}</div></section>
  <section class="admin-box"><h2>اللي اتشال</h2><div class="admin-list">${itemRows(syncItems(run, 'removed'))}</div>
  <h2>اللي اتنقل أو اتغير اسمه</h2><div class="admin-list">${itemRows(
    [...syncItems(run, 'moved'), ...syncItems(run, 'renamed')],
    (x) => (x.from ? ` · كان اسمه «${esc(x.from)}»` : x.fromNote ? ` · كان في: ${esc(x.fromNote)}` : ''),
  )}</div></section>
  <section class="admin-box"><h2>مجلدات فشلت قراءتها</h2><p>بيتساب محتواها القديم زي ما هو لحد ما Drive يرد تاني.</p><div class="admin-list">${
    stale
      .map(
        (s) =>
          `<div class="admin-row"><span>${esc(s.note || s.id)}<small>${esc(s.category)} · ${esc(s.reason)} · اتساب ${Number(s.kept || 0)} عنصر</small></span></div>`,
      )
      .join('') || '<p class="admin-muted">لا يوجد.</p>'
  }</div></section>
  <section class="admin-box"><h2>آخر 20 تشغيل</h2><div class="admin-list">${
    (status.runs || [])
      .map(
        (r) =>
          `<div class="admin-row"><span>${esc(statusLabels[r.status] || r.status)} · ${r.mode === 'dry-run' ? 'تجربة' : 'حقيقي'}<small>${esc(when(r.finishedAt || r.receivedAt))} · +${Number(r.totals?.added || 0)} −${Number(r.totals?.removed || 0)}${r.gateCodes?.length ? ` · وقف: ${esc(r.gateCodes.join('، '))}` : ''}</small></span>${r.runUrl ? `<a class="button ghost" href="${esc(r.runUrl)}" target="_blank" rel="noopener">GitHub</a>` : ''}</div>`,
      )
      .join('') || '<p class="admin-muted">لا يوجد.</p>'
  }</div></section>`;
  tickSync();
  const dispatch = async (dryRun, button) => {
    const question = dryRun
      ? 'تشغيل تجربة؟ هتقرأ Drive وتطلع تقرير من غير ما تغيّر الموقع.'
      : 'تشغيل حقيقي؟ لو فيه تغييرات هتتحفظ وتنزل على الموقع.';
    if (!confirm(question)) return;
    button.disabled = true;
    try {
      const result = await req('/api/admin/sync/run', {
        method: 'POST',
        body: JSON.stringify({ dryRun, allowRemovals: false }),
      });
      if (result.queued) {
        toast(
          `${result.tokenExpired ? 'توكن GitHub انتهت صلاحيته، فالتشغيل هيمشي من غيره. ' : ''}اتسجّل طلب التشغيل ✓ هيبدأ خلال نص ساعة تقريبًا، والنتيجة هتظهر هنا.`,
        );
        drawSync();
      } else toast('اتبعت طلب التشغيل لـ GitHub. النتيجة هتظهر هنا لما يخلص (حوالي 4 دقايق).');
    } catch (error) {
      toast(githubErrors[error.code] || error.message);
    } finally {
      button.disabled = false;
    }
  };
  wireGithubConnect();
  const cancel = document.querySelector('#sync-cancel');
  if (cancel)
    cancel.onclick = async () => {
      cancel.disabled = true;
      try {
        await req('/api/admin/sync/run', { method: 'DELETE' });
        toast('اتلغى طلب التشغيل.');
        drawSync();
      } catch (error) {
        toast(error.message);
        cancel.disabled = false;
      }
    };
  document.querySelector('#sync-run').onclick = (e) => dispatch(false, e.currentTarget);
  document.querySelector('#sync-dry').onclick = (e) => dispatch(true, e.currentTarget);
  document.querySelector('#sync-pause').onclick = async (e) => {
    const button = e.currentTarget;
    button.disabled = true;
    try {
      await req('/api/admin/sync/pause', {
        method: 'POST',
        body: JSON.stringify({ paused: !status.paused }),
      });
      toast(status.paused ? 'المزامنة رجعت تشتغل.' : 'المزامنة اتوقفت مؤقتًا.');
      drawSync();
    } catch (error) {
      toast(error.message);
      button.disabled = false;
    }
  };
}

export { span, syncDashboard, when };
