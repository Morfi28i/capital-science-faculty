import { dhikrStrip } from '/adhkar.js';
import { app, esc, labels, req, toast } from '/dash/core.js';

import { sidebar, wireShell } from '/dash/shell.js';

// The lecture-to-slides agent: today's use, the off switch, the limits and the latest jobs.
async function slidesDashboard() {
  app.innerHTML = `<div class="admin-layout">${sidebar()}<main class="admin-main">${dhikrStrip()}<div class="admin-head"><div><span class="section-index">SLIDES AGENT</span><h1>${labels.slides}</h1></div><button class="button ghost" id="logout">خروج</button></div><div id="slides-admin"><p class="muted">بنحمّل…</p></div></main></div>`;
  wireShell();
  const box = document.querySelector('#slides-admin');
  let s;
  try {
    s = await req('/api/admin/slides');
  } catch (e) {
    box.innerHTML = `<p role="alert">${esc(e.message || 'حصلت مشكلة')}</p>`;
    return;
  }
  const { config: c } = s;
  const readyCount = s.providers.filter((p) => p.ready).length;
  box.innerHTML = `<div class="slides-admin-top"><div class="sa-stat"><b>${esc(s.usedToday)}</b><span>من ${esc(c.globalDaily)} طلب النهارده</span></div><div class="sa-stat"><b>${s.mock ? 'تجربة' : `${readyCount} من ${s.providers.length}`}</b><span>شركات متوصلة</span></div><div class="sa-stat"><b>${c.paused ? 'واقفة' : 'شغالة'}</b><span>حالة الخدمة</span></div></div><form id="slides-config" class="sa-form"><label>كل طالب في اليوم<input name="perStudentDaily" type="number" min="0" max="50" value="${esc(c.perStudentDaily)}"></label><label>الموقع كله في اليوم<input name="globalDaily" type="number" min="0" max="100000" value="${esc(c.globalDaily)}"></label><label>رسالة للطلبة وقت الإيقاف<input name="message" maxlength="240" value="${esc(c.message)}"></label><div class="sa-buttons"><button class="button primary">احفظ</button><button type="button" class="button ghost" id="slides-pause">${c.paused ? 'شغّل الخدمة' : 'وقّف الخدمة دلوقتي'}</button></div></form><h2>الشركات</h2><ul class="sa-jobs">${s.providers.map((p) => `<li><b>${esc(p.label)}</b><span>${p.ready ? `${esc(p.keys)} مفتاح · ${esc(p.used)}${p.daily ? ` من ${esc(p.daily)}` : ''} النهارده` : `مفيش مفتاح: <code dir="ltr">${esc(p.env.join(' + '))}</code>`}</span></li>`).join('')}</ul><h2>الموديلات</h2><div class="sa-buttons"><button type="button" class="button ghost" id="slides-check">جرّب كل الموديلات دلوقتي</button></div><ul class="sa-jobs" id="slides-families">${s.families.map((f) => `<li><label><input type="checkbox" data-family="${esc(f.id)}" ${f.enabled ? 'checked' : ''}> <b>${esc(f.label)}</b></label><span dir="ltr">${f.routes.map((r) => esc(r.provider)).join(' · ')}</span></li>`).join('')}</ul><ul class="sa-jobs" id="slides-check-out"></ul><h2>آخر الطلبات</h2><ul class="sa-jobs">${s.jobs.map((j) => `<li><b dir="auto">${esc(j.title || j.name)}</b><span>${esc(j.family || '')} · ${esc(j.status)}${j.error ? ` · ${esc(j.error)}` : ''}</span></li>`).join('') || '<li>لسه مفيش طلبات.</li>'}</ul>`;
  const save = async (data) => {
    await req('/api/admin/slides', { method: 'POST', body: JSON.stringify(data) });
    toast('اتحفظ');
    slidesDashboard();
  };
  box.querySelector('#slides-pause').onclick = () => save({ paused: !c.paused });
  box.querySelector('#slides-config').onsubmit = (e) => {
    e.preventDefault();
    const f = e.target.elements;
    save({
      perStudentDaily: Number(f.perStudentDaily.value),
      globalDaily: Number(f.globalDaily.value),
      message: f.message.value,
    });
  };
  box.querySelectorAll('[data-family]').forEach((input) => {
    input.onchange = () =>
      save({
        disabled: [...box.querySelectorAll('[data-family]')]
          .filter((x) => !x.checked)
          .map((x) => x.dataset.family),
      });
  });
  const words = {
    ok: 'شغال',
    nokey: 'مفيش مفتاح',
    busy: 'زحمة',
    blocked: 'المفتاح مرفوض',
    gemini: 'الموديل مش بيرد',
    badjson: 'رد غير مفهوم',
  };
  box.querySelector('#slides-check').onclick = async (e) => {
    e.target.disabled = true;
    const out = box.querySelector('#slides-check-out');
    out.innerHTML = '<li>بنجرّب…</li>';
    try {
      const { routes } = await req('/api/admin/slides/check', { method: 'POST', body: '{}' });
      out.innerHTML = routes
        .map(
          (r) =>
            `<li><b>${esc(r.family)}</b><span dir="ltr">${esc(r.provider)}${r.key ? ` #${esc(r.key)}` : ''} · ${esc(r.model)}</span><span>${esc(words[r.result] || r.result)}</span></li>`,
        )
        .join('');
    } catch (error) {
      out.innerHTML = `<li role="alert">${esc(error.message)}</li>`;
    }
    e.target.disabled = false;
  };
}

export { slidesDashboard };
