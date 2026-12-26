import { L, esc } from '/squeeze/core.js';
import { LOOK_KEY, drawSummary, segmented, store } from '/squeeze/options.js';
import { panel } from '/squeeze/page.js';
import { resetFrames } from '/squeeze/viewer.js';

// ---------- Customizing how the slides look: instant, with no new request ----------
const THEMES = {
  study: {
    name: () => L('زي NotebookLM', 'NotebookLM style'),
    bg: '#f5f7fc',
    ink: '#15233f',
    accent: '#15233f',
    second: '#e0a526',
    soft: '#e7ecf8',
    card: '#ffffff',
    grid: '#e3e8f3',
  },
  night: {
    name: () => L('ليلي', 'Night'),
    bg: '#0f1612',
    ink: '#e8eee5',
    accent: '#9fd6b0',
    second: '#e6b964',
    soft: '#1c2f24',
  },
  paper: {
    name: () => L('ورق', 'Paper'),
    bg: '#fffdf8',
    ink: '#17241c',
    accent: '#1d4632',
    second: '#c98f36',
    soft: '#e3ecdf',
  },
  board: {
    name: () => L('سبورة', 'Chalkboard'),
    bg: '#16302a',
    ink: '#f2f2e6',
    accent: '#f6e05e',
    second: '#9ae6b4',
    soft: '#1f3f37',
  },
  blueprint: {
    name: () => L('مخطط هندسي', 'Blueprint'),
    bg: '#0b2a4a',
    ink: '#e6f1ff',
    accent: '#7cc4ff',
    second: '#ffd166',
    soft: '#123c66',
  },
  lab: {
    name: () => L('معمل', 'Lab'),
    bg: '#f4f8fb',
    ink: '#12263a',
    accent: '#1f6fb2',
    second: '#18a999',
    soft: '#dcebf6',
  },
  sunset: {
    name: () => L('غروب', 'Sunset'),
    bg: '#fff7ef',
    ink: '#3a1d14',
    accent: '#d9480f',
    second: '#f59f00',
    soft: '#ffe8d6',
  },
  ink: {
    name: () => L('بنفسجي', 'Violet'),
    bg: '#12131a',
    ink: '#eceaf6',
    accent: '#a78bfa',
    second: '#f0abfc',
    soft: '#231f38',
  },
  mono: {
    name: () => L('أبيض وأسود', 'Black and white'),
    bg: '#ffffff',
    ink: '#111111',
    accent: '#111111',
    second: '#777777',
    soft: '#eeeeee',
  },
};
const FONTS = {
  display: "'Alexandria', 'IBM Plex Sans Arabic', system-ui, sans-serif",
  body: "'IBM Plex Sans Arabic', system-ui, sans-serif",
  serif: "'Noto Naskh Arabic', 'Times New Roman', Georgia, serif",
};
const RATIOS = { wide: [1280, 720], classic: [1280, 960], a4: [960, 1358] };
const lookDefaults = {
  theme: 'study',
  font: 'display',
  layout: 'classic',
  ratio: 'wide',
  size: 100,
  numbers: false,
  brand: true,
  cover: false,
  author: '',
  footer: '',
};
const getLook = () => {
  const l = { ...lookDefaults, ...store.get(LOOK_KEY) };
  if (!THEMES[l.theme]) l.theme = lookDefaults.theme;
  if (!FONTS[l.font]) l.font = lookDefaults.font;
  if (!RATIOS[l.ratio]) l.ratio = lookDefaults.ratio;
  if (!['classic', 'center', 'band', 'bigtitle'].includes(l.layout)) l.layout = lookDefaults.layout;
  l.size = Math.min(140, Math.max(70, Number(l.size) || 100));
  return l;
};
const themeOf = (l) => {
  const t = THEMES[l.theme];
  return { ...t, card: t.card || t.soft };
};
function lookPanel(l) {
  return `<details class="slides-models custom-panel look-panel"><summary>${L('خصّص الشكل', 'Customize the look')}</summary>${lookBody(l)}</details>`;
}
function lookBody(l) {
  return `<div class="custom-body look-body"><div class="theme-row" role="group" aria-label="${L('الثيم', 'Theme')}">${Object.entries(
    THEMES,
  )
    .map(
      ([k, t]) =>
        `<button type="button" class="theme-chip ${k === l.theme ? 'on' : ''}" data-theme-pick="${k}" aria-pressed="${k === l.theme}" style="--c1:${t.bg};--c2:${t.accent};--c3:${t.second}"><i></i>${t.name()}</button>`,
    )
    .join('')}</div>${segmented(
    'layout',
    L('الترتيب', 'Layout'),
    [
      ['classic', L('كلاسيك', 'Classic')],
      ['center', L('في النص', 'Centered')],
      ['band', L('شريط جانبي', 'Side band')],
      ['bigtitle', L('عنوان ضخم', 'Huge title')],
    ],
    l.layout,
  )}${segmented(
    'font',
    L('الخط', 'Font'),
    [
      ['body', L('عادي', 'Regular')],
      ['display', L('عريض', 'Bold')],
      ['serif', L('كلاسيكي', 'Classic')],
    ],
    l.font,
  )}${segmented(
    'ratio',
    L('المقاس', 'Format'),
    [
      ['wide', '16:9'],
      ['classic', '4:3'],
      ['a4', 'A4'],
    ],
    l.ratio,
  )}<label class="custom-range">${L('حجم الكلام', 'Text size')}: <b class="look-size-now">${l.size}%</b><input type="range" name="size" min="70" max="140" step="5" value="${l.size}"></label><fieldset class="slides-langs"><legend class="sr-only">${L('إضافات', 'Extras')}</legend>${[
    ['numbers', L('أرقام الصفحات', 'Page numbers')],
    ['brand', L('اسم الموقع', 'Site name')],
    ['cover', L('صفحة غلاف', 'Cover page')],
  ]
    .map(
      ([k, t]) =>
        `<label class="slides-lang"><input type="checkbox" name="${k}" ${l[k] ? 'checked' : ''}><span>${t}</span></label>`,
    )
    .join(
      '',
    )}</fieldset><div class="look-fields"><label class="custom-text">${L('اسمك على الغلاف', 'Your name on the cover')}<input name="author" maxlength="60" value="${esc(l.author)}"></label><label class="custom-text">${L('كلام تحت كل صفحة', 'Text under every page')}<input name="footer" maxlength="60" value="${esc(l.footer)}"></label></div><div class="slides-actions"><button type="button" class="button ghost" data-look-surprise>${L('فاجئني', 'Surprise me')}</button><button type="button" class="button ghost" data-look-reset>${L('رجّع الأصلي', 'Back to default')}</button></div></div>`;
}
// Every look control repaints at once: the studio's preview before generating, the real slides after.
function paintLook(next) {
  store.set(LOOK_KEY, next);
  panel()
    ?.querySelectorAll('.look-body')
    .forEach((body) => syncLook(body, next));
  drawSummary();
  resetFrames();
}
function syncLook(body, l) {
  body.querySelectorAll('[data-theme-pick]').forEach((b) => {
    const on = b.dataset.themePick === l.theme;
    b.classList.toggle('on', on);
    b.setAttribute('aria-pressed', on);
  });
  body.querySelectorAll('input[type=radio]').forEach((r) => (r.checked = l[r.name] === r.value));
  body.querySelectorAll('input[type=checkbox]').forEach((c) => (c.checked = Boolean(l[c.name])));
  const size = body.querySelector('input[name=size]');
  size.value = l.size;
  body.querySelector('.look-size-now').textContent = `${l.size}%`;
  body.querySelectorAll('input[name=author],input[name=footer]').forEach((i) => {
    if (document.activeElement !== i) i.value = l[i.name];
  });
}
function wireLook(body) {
  body
    .querySelectorAll('[data-theme-pick]')
    .forEach((b) => (b.onclick = () => paintLook({ ...getLook(), theme: b.dataset.themePick })));
  body
    .querySelectorAll('input[type=radio]')
    .forEach((r) => (r.onchange = () => paintLook({ ...getLook(), [r.name]: r.value })));
  body
    .querySelectorAll('input[type=checkbox]')
    .forEach((c) => (c.onchange = () => paintLook({ ...getLook(), [c.name]: c.checked })));
  body.querySelector('input[name=size]').oninput = (e) =>
    paintLook({ ...getLook(), size: Number(e.target.value) });
  body
    .querySelectorAll('input[name=author],input[name=footer]')
    .forEach((i) => (i.oninput = () => paintLook({ ...getLook(), [i.name]: i.value })));
  body.querySelector('[data-look-reset]').onclick = () => paintLook({ ...lookDefaults });
  body.querySelector('[data-look-surprise]').onclick = () => {
    const any = (list) => list[Math.floor(Math.random() * list.length)];
    paintLook({
      ...getLook(),
      theme: any(Object.keys(THEMES)),
      font: any(Object.keys(FONTS)),
      layout: any(['classic', 'center', 'band', 'bigtitle']),
    });
  };
}

export { FONTS, RATIOS, THEMES, getLook, lookBody, lookDefaults, lookPanel, themeOf, wireLook };
