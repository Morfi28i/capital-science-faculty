import {
  editingId,
  esc,
  items,
  kind,
  labels,
  publishSiteUpdate,
  req,
  setEditingId,
  setItems,
  toast,
} from '/dash/core.js';

function itemFormFields() {
  return `<label>الاسم بالعربية<input name="title" required maxlength="180" placeholder="اسم المجموعة أو الملف"></label><label class="advanced">الاسم بالإنجليزية<input name="titleEn" maxlength="180" placeholder="English title"></label><label class="wide">الرابط<input name="url" type="url" required placeholder="https://…" dir="ltr"></label><label>التصنيف<input name="category" maxlength="180" placeholder="مثال: مواد عامة" list="category-options"></label><label class="advanced">التصنيف بالإنجليزية<input name="categoryEn" maxlength="180" placeholder="e.g. Core courses"></label><label class="wide advanced">ملاحظة تظهر على البطاقة<textarea name="note" maxlength="600" rows="2"></textarea></label>`;
}
function startEditing(item) {
  const form = document.querySelector('#item-form');
  setEditingId(item.id);
  for (const field of ['title', 'titleEn', 'url', 'category', 'categoryEn', 'note']) {
    // Subject groups keep the Arabic name in titleAr and the English one in title.
    let value = item[field] || '';
    if (field === 'title' && item.titleAr) value = item.titleAr;
    if (field === 'titleEn' && item.titleAr && !item.titleEn) value = item.title || '';
    form.elements[field].value = value;
  }
  document.querySelector('#item-form-title').textContent = `تعديل: ${item.titleAr || item.title}`;
  document.querySelector('#item-submit').textContent = 'حفظ التعديل';
  document.querySelector('#cancel-edit').hidden = false;
  renderItems();
  form.scrollIntoView({ behavior: 'smooth', block: 'center' });
  form.elements.title.focus({ preventScroll: true });
}
function stopEditing() {
  setEditingId(null);
  const form = document.querySelector('#item-form');
  form.reset();
  document.querySelector('#item-form-title').textContent = 'إضافة عنصر';
  document.querySelector('#item-submit').textContent = 'إضافة العنصر';
  document.querySelector('#cancel-edit').hidden = true;
  renderItems();
}
async function loadStorageStatus() {
  const status = document.querySelector('#storage-status');
  try {
    const site = await req('/api/site');
    status.textContent = site.contentStoragePersistent
      ? 'الحفظ الدائم مفعّل عبر Firebase Firestore.'
      : 'تنبيه: قاعدة Firebase غير متصلة؛ لن تُحفظ التعديلات بعد إعادة تشغيل الخادم.';
    status.dataset.persistent = String(Boolean(site.contentStoragePersistent));
  } catch {
    status.textContent = 'تعذر التحقق من حالة الحفظ.';
  }
}
function renderItems() {
  const list = document.querySelector('#list');
  if (!list) return;
  const q = (document.querySelector('#item-search')?.value || '').trim().toLocaleLowerCase();
  const shown = items.filter((x) =>
    `${x.title || ''} ${x.titleAr || ''} ${x.titleEn || ''} ${x.url || ''} ${x.category || ''}`
      .toLocaleLowerCase()
      .includes(q),
  );
  list.innerHTML =
    shown
      .map(
        (x) =>
          `<div class="admin-row ${x.id === editingId ? 'editing' : ''}"><span>${esc(x.titleAr || x.title)}<small>${esc(x.category ? `${x.category} · ` : '')}${esc(x.url)}</small></span><button class="edit" data-id="${esc(x.id)}">تعديل</button><button class="delete" data-id="${esc(x.id)}">حذف</button></div>`,
      )
      .join('') || `<p class="admin-muted">${q ? 'لا توجد نتائج.' : 'لا توجد عناصر بعد.'}</p>`;
  list.querySelectorAll('.delete').forEach(
    (b) =>
      (b.onclick = async () => {
        const item = items.find((x) => x.id === b.dataset.id);
        if (!confirm(`حذف «${item?.titleAr || item?.title}»؟ لا يمكن التراجع.`)) return;
        try {
          await req(`/api/admin/${kind}/${encodeURIComponent(b.dataset.id)}`, {
            method: 'DELETE',
          });
          publishSiteUpdate();
          if (editingId === b.dataset.id) stopEditing();
          toast('تم الحذف');
          loadItems();
        } catch (error) {
          toast(error.message);
        }
      }),
  );
  list
    .querySelectorAll('.edit')
    .forEach((b) => (b.onclick = () => startEditing(items.find((x) => x.id === b.dataset.id))));
}
async function loadItems() {
  try {
    setItems(await req(`/api/admin/${kind}`));
    const categories = [...new Set(items.map((x) => x.category).filter(Boolean))];
    document.querySelector('#category-options').innerHTML = categories
      .map((c) => `<option value="${esc(c)}"></option>`)
      .join('');
    renderItems();
    renderOverview();
  } catch (e) {
    toast(e.message);
  }
}
// A quick visual summary above the list: totals, then one bar per category and per link type.
const kindNames = {
  facebook: 'فيسبوك',
  whatsapp: 'واتساب',
  telegram: 'تيليجرام',
  drive: 'Drive',
  link: 'روابط',
};
function renderOverview() {
  const box = document.querySelector('#overview');
  if (!box) return;
  const count = (key) =>
    Object.entries(
      items.reduce(
        (acc, x) => ((acc[x[key] || 'بدون تصنيف'] = (acc[x[key] || 'بدون تصنيف'] || 0) + 1), acc),
        {},
      ),
    ).sort((a, b) => b[1] - a[1]);
  const bars = (rows, names = {}) =>
    rows
      .slice(0, 6)
      .map(
        ([name, n], i) =>
          `<div class="ov-bar" style="--share:${n / Math.max(1, items.length)};--i:${i}"><span>${esc(names[name] || name)}</span><b>${n.toLocaleString('ar-EG')}</b><i></i></div>`,
      )
      .join('');
  const categories = count('category'),
    kinds = count('kind');
  box.innerHTML = `<div class="ov-card ov-total"><span class="ov-orb" aria-hidden="true"></span><b>${items.length.toLocaleString('ar-EG')}</b><small>عنصر في ${esc(labels[kind])}</small></div><div class="ov-card"><h3>التصنيفات</h3>${bars(categories) || '<p class="admin-muted">لا يوجد.</p>'}</div><div class="ov-card"><h3>نوع الروابط</h3>${bars(kinds, kindNames) || '<p class="admin-muted">لا يوجد.</p>'}</div>`;
}

export { itemFormFields, loadItems, loadStorageStatus, renderItems, stopEditing };
