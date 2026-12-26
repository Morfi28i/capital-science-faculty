import { dhikrStrip } from '/adhkar.js';
import { itemFormFields, loadItems, loadStorageStatus, renderItems, stopEditing } from '/dash/content.js';
import {
  app,
  brand,
  editingId,
  kind,
  labels,
  livePill,
  onLive,
  publishSiteUpdate,
  req,
  setEditingId,
  setKind,
  startLive,
  toast,
} from '/dash/core.js';
import { healthDashboard } from '/dash/health.js';
import { installButton } from '/dash/install.js';
import { login, passwordDialog } from '/dash/login.js';
import { messagesDashboard } from '/dash/messages.js';
import { slidesDashboard } from '/dash/slides.js';
import { syncDashboard } from '/dash/sync.js';

function sidebar() {
  return `<aside class="admin-side">${brand}<nav class="admin-nav" aria-label="الأقسام">${Object.entries(
    labels,
  )
    .map(
      ([k, v]) =>
        `<button data-kind="${k}" class="${kind === k ? 'active' : ''}" ${kind === k ? 'aria-current="page"' : ''}>${v}</button>`,
    )
    .join(
      '',
    )}</nav><button class="admin-pass-open" type="button" id="password-open"><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="5" y="10.5" width="14" height="10" rx="2.5"/><path d="M8.5 10.5V7.5a3.5 3.5 0 0 1 7 0v3"/><circle cx="12" cy="15.5" r="1.4"/></svg>تغيير كلمة المرور</button>${installButton()}</aside>`;
}
function wireShell() {
  document.querySelectorAll('[data-kind]').forEach(
    (b) =>
      (b.onclick = () => {
        setKind(b.dataset.kind);
        dashboard();
      }),
  );
  document.querySelector('#password-open').onclick = passwordDialog;
  document.querySelector('#logout').onclick = async () => {
    try {
      await req('/api/admin/logout', { method: 'POST' });
    } catch {}
    login();
  };
}
function dashboard() {
  setEditingId(null);
  if (kind === 'sync') return syncDashboard();
  if (kind === 'slides') return slidesDashboard();
  if (kind === 'messages') return messagesDashboard();
  if (kind === 'health') return healthDashboard();
  app.innerHTML = `<div class="admin-layout">${sidebar()}<main class="admin-main">${dhikrStrip()}<div class="admin-head"><div><span class="section-index">CONTENT MANAGEMENT</span><h1>${labels[kind]}</h1></div>${livePill}<button class="button ghost" id="mode-toggle">الوضع البسيط</button><a class="button ghost" href="/" target="_blank" rel="noopener">عرض الموقع</a><button class="button" id="logout">تسجيل الخروج</button></div><div id="storage-status" class="storage-status" role="status"></div><section class="admin-overview" id="overview" aria-label="نظرة سريعة"></section><section class="admin-box"><h2 id="item-form-title">إضافة عنصر</h2><form class="admin-form" id="item-form">${itemFormFields()}<datalist id="category-options"></datalist><div class="admin-form-actions"><button class="button primary" id="item-submit">إضافة العنصر</button><button class="button ghost" type="button" id="cancel-edit" hidden>إلغاء التعديل</button></div></form></section><section class="admin-box"><div class="admin-toolbar"><h2>العناصر الحالية</h2><input id="item-search" type="search" placeholder="ابحث في العناصر…"></div><div class="admin-list" id="list"><p class="admin-muted">جارٍ التحميل…</p></div></section></main></div>`;
  wireShell();
  startLive();
  onLive({ site: () => !editingId && loadItems() });
  const layout = document.querySelector('.admin-layout'),
    modeButton = document.querySelector('#mode-toggle');
  const setMode = (mode) => {
    layout.classList.toggle('simple-mode', mode === 'simple');
    modeButton.textContent = mode === 'simple' ? 'الوضع المتقدم' : 'الوضع البسيط';
  };
  setMode(localStorage.getItem('cs-admin-mode') === 'simple' ? 'simple' : 'advanced');
  modeButton.onclick = () => {
    const mode = layout.classList.contains('simple-mode') ? 'advanced' : 'simple';
    localStorage.setItem('cs-admin-mode', mode);
    setMode(mode);
  };
  const itemForm = document.querySelector('#item-form');
  itemForm.onsubmit = async (e) => {
    e.preventDefault();
    const o = Object.fromEntries(new FormData(itemForm));
    // Save every item in one shape (Arabic in title, English in titleEn); clear the older titleAr field.
    o.titleAr = '';
    const url = o.url.toLowerCase();
    o.kind =
      url.includes('facebook.com') || url.includes('fb.com')
        ? 'facebook'
        : url.includes('drive.google.com')
          ? 'drive'
          : url.includes('t.me/')
            ? 'telegram'
            : url.includes('whatsapp.com') || url.includes('wa.me')
              ? 'whatsapp'
              : 'link';
    const button = document.querySelector('#item-submit');
    button.disabled = true;
    try {
      if (editingId) {
        await req(`/api/admin/${kind}/${encodeURIComponent(editingId)}`, {
          method: 'PUT',
          body: JSON.stringify(o),
        });
        toast('تم حفظ التعديل');
      } else {
        await req(`/api/admin/${kind}`, {
          method: 'POST',
          body: JSON.stringify(o),
        });
        toast('تمت إضافة العنصر');
      }
      publishSiteUpdate();
      stopEditing();
      loadItems();
    } catch (er) {
      toast(er.message);
    } finally {
      button.disabled = false;
    }
  };
  document.querySelector('#cancel-edit').onclick = stopEditing;
  document.querySelector('#item-search').oninput = renderItems;
  loadItems();
  loadStorageStatus();
}

export { dashboard, sidebar, wireShell };
