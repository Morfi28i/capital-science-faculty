import { drawSlide } from '/slides-draw.js';
import { L, ctx, esc, status } from '/squeeze/core.js';
import { FONTS, RATIOS, THEMES, getLook, themeOf } from '/squeeze/look.js';
import { panel } from '/squeeze/page.js';

// ---------- Customizing what the slides say ----------
const CHOICES_KEY = 'cs-slides-choices';
const LOOK_KEY = 'cs-slides-look';
const store = {
  get(key) {
    try {
      return JSON.parse(localStorage.getItem(key) || '{}') || {};
    } catch {
      return {};
    }
  },
  set(key, value) {
    try {
      localStorage.setItem(key, JSON.stringify(value));
    } catch {}
  },
};
// Simple means the settings agreed for the lectures: a detailed deck in the file's language plus Arabic, nothing to choose.
const MODE_KEY = 'cs-slides-mode';
const getMode = () => {
  try {
    return localStorage.getItem(MODE_KEY) === 'advanced' ? 'advanced' : 'simple';
  } catch {
    return 'simple';
  }
};
const contentDefaults = {
  drawing: 'drawn',
  format: 'detailed',
  depth: 'exhaustive',
  tone: 'simple',
  focus: 'understand',
  slides: 4,
  images: 'few',
  extras: [],
  custom: '',
};
const countLabel = (n) =>
  Number(n) < 5
    ? L(
        'تلقائي: حوالي 10 وبحد أقصى 15، والملف الكبير أكتر',
        'Auto: about 10, 15 at most, more for a big file',
      )
    : String(n);
const recipes = () => [
  {
    id: 'exam',
    label: L('ليلة الامتحان', 'Night before the exam'),
    set: {
      depth: 'normal',
      tone: 'simple',
      focus: 'exam',
      slides: 20,
      extras: ['questions', 'mistakes', 'formulas'],
    },
  },
  {
    id: 'quick',
    label: L('مراجعة في 5 دقايق', '5-minute revision'),
    set: { depth: 'brief', tone: 'simple', focus: 'revision', slides: 8, extras: ['formulas'] },
  },
  {
    id: 'baladi',
    label: L('اشرحها بالعامية', 'Explain in Egyptian'),
    set: {
      depth: 'detailed',
      tone: 'egyptian',
      focus: 'understand',
      slides: 25,
      extras: ['examples', 'mnemonics'],
    },
  },
  {
    id: 'all',
    label: L('كل حاجة بالتفصيل', 'Everything in detail'),
    set: {
      depth: 'exhaustive',
      tone: 'formal',
      focus: 'understand',
      slides: 40,
      extras: ['examples', 'terms', 'formulas', 'steps'],
    },
  },
];
const segmented = (name, legend, rows, value) =>
  `<fieldset class="slides-langs"><legend>${legend}</legend>${rows.map(([v, t]) => `<label class="slides-lang"><input type="radio" name="${name}" value="${v}" ${v === value ? 'checked' : ''}><span>${t}</span></label>`).join('')}</fieldset>`;
function contentPanel() {
  const c = { ...contentDefaults, ...store.get(CHOICES_KEY) };
  const extras = [
    ['examples', L('أمثلة محلولة', 'Worked examples')],
    ['questions', L('أسئلة امتحان بإجاباتها', 'Exam questions with answers')],
    ['terms', L('قاموس المصطلحات', 'Glossary of terms')],
    ['formulas', L('كل القوانين في مكان واحد', 'All formulas in one place')],
    ['mnemonics', L('حيل للحفظ', 'Memory tricks')],
    ['compare', L('مقارنات', 'Comparisons')],
    ['steps', L('خطوات مترقمة', 'Numbered steps')],
    ['mistakes', L('أخطاء شائعة', 'Common mistakes')],
  ];
  return `<div class="custom-body"><div class="recipes">${recipes()
    .map((r) => `<button type="button" class="recipe" data-recipe="${r.id}">${r.label}</button>`)
    .join('')}</div>${segmented(
    'drawing',
    L('الرسم', 'Drawing'),
    [
      ['drawn', L('مرسومة (حوالي 5 دقايق)', 'Drawn (about 5 minutes)')],
      ['best', L('أقرب شكل لـ NotebookLM (حوالي 15 دقيقة)', 'Closest to NotebookLM (about 15 minutes)')],
      ['fast', L('مخططات سريعة (ثواني)', 'Quick diagrams (seconds)')],
    ],
    c.drawing || 'drawn',
  )}${segmented(
    'format',
    L('النوع', 'Format'),
    [
      ['detailed', L('عرض مفصّل', 'Detailed deck')],
      ['presenter', L('شرائح للمقدّم', 'Presenter slides')],
    ],
    c.format,
  )}${segmented(
    'images',
    L('الرسومات', 'Illustrations'),
    [
      ['none', L('من غير', 'None')],
      ['few', L('شوية', 'Some')],
      ['many', L('كتير', 'Many')],
    ],
    c.images,
  )}${segmented(
    'depth',
    L('التفصيل', 'Detail'),
    [
      ['brief', L('مختصر', 'Brief')],
      ['normal', L('متوسط', 'Medium')],
      ['detailed', L('مفصّل', 'Detailed')],
      ['exhaustive', L('كل كلمة', 'Every word')],
    ],
    c.depth,
  )}${segmented(
    'tone',
    L('الأسلوب', 'Tone'),
    [
      ['formal', L('أكاديمي', 'Academic')],
      ['simple', L('بسيط', 'Simple')],
      ['egyptian', L('بالعامية', 'Egyptian Arabic')],
    ],
    c.tone,
  )}${segmented(
    'focus',
    L('الهدف', 'Goal'),
    [
      ['understand', L('أفهم', 'Understand')],
      ['exam', L('أنجح في الامتحان', 'Pass the exam')],
      ['revision', L('أراجع بسرعة', 'Revise fast')],
    ],
    c.focus,
  )}<label class="custom-range">${L('الطول', 'Length')}: <b id="slides-count-now">${countLabel(c.slides)}</b><input type="range" name="slides" min="4" max="40" value="${c.slides}"></label><fieldset class="slides-langs"><legend>${L('ضيف كمان', 'Also add')}</legend>${extras.map(([v, t]) => `<label class="slides-lang"><input type="checkbox" name="extras" value="${v}" ${c.extras.includes(v) ? 'checked' : ''}><span>${t}</span></label>`).join('')}</fieldset><label class="custom-text">${L('اوصف السلايدز اللي عايزها', 'Describe the deck you want')}<textarea name="custom" maxlength="1000" rows="3" placeholder="${L('مثلًا: ركّز على الباب التالت، واشرح كل قانون بمثال', 'For example: focus on chapter three, and explain each law with an example')}">${esc(c.custom)}</textarea></label></div>`;
}
function readContentOptions(form) {
  if (getMode() === 'simple')
    return {
      ...contentDefaults,
      format: form.elements.simpleFormat?.value || 'detailed',
      extras: [],
      custom: '',
      slides: 0,
    };
  const e = form.elements;
  return {
    drawing: e.drawing.value,
    format: e.format.value,
    images: e.images.value,
    depth: e.depth.value,
    tone: e.tone.value,
    focus: e.focus.value,
    slides: Number(e.slides.value),
    extras: [...form.querySelectorAll('input[name=extras]:checked')].map((x) => x.value),
    custom: e.custom.value.trim(),
  };
}
function saveChoices(form) {
  store.set(CHOICES_KEY, readContentOptions(form));
}
function applyRecipe(form, id) {
  const r = recipes().find((x) => x.id === id);
  if (!r) return;
  const e = form.elements;
  e.depth.value = r.set.depth;
  e.tone.value = r.set.tone;
  e.focus.value = r.set.focus;
  e.slides.value = r.set.slides;
  form.querySelector('#slides-count-now').textContent = countLabel(r.set.slides);
  form.querySelectorAll('input[name=extras]').forEach((x) => (x.checked = r.set.extras.includes(x.value)));
  form.querySelectorAll('.recipe').forEach((b) => b.classList.toggle('on', b.dataset.recipe === id));
}
// ---------- The live preview: a sample slide that answers every choice at once ----------
function sampleSlide(form) {
  const o = readContentOptions(form),
    lang = form.elements.lang.value,
    ar = lang === 'ar' || lang === 'both' || (lang === 'source' && ctx.lang() === 'ar');
  const it = (a, e, x, y) => ({ title: ar ? a : e, text: o.depth === 'brief' ? '' : ar ? x : y });
  const simple =
    o.tone === 'egyptian'
      ? ['بيغطي الأسطح', 'بيربط ويدعم', 'بيحرّك الجسم', 'بينقل الإشارات']
      : ['يغطي الأسطح والتجاويف', 'يربط الأعضاء ويدعمها', 'مسؤول عن الحركة', 'ينقل الإشارات'];
  return {
    title: ar ? 'تصنيف الأنسجة الأربعة (Tissues)' : 'The four foundational tissues',
    bullets: [],
    formula: '',
    note:
      o.focus === 'exam'
        ? ar
          ? 'بييجي كتير في الامتحان: احفظ الأربع أنواع.'
          : 'Often on the exam: know all four types.'
        : o.format === 'presenter'
          ? ar
            ? 'نقطة الكلام: ابدأ بالمثال.'
            : 'Talking point: start with the example.'
          : '',
    visual: {
      type: 'tree',
      root: ar ? 'النسيج (Tissue)' : 'Tissue',
      items: [
        it('طلائي', 'Epithelial', simple[0], 'Covers surfaces and cavities'),
        it('ضام', 'Connective', simple[1], 'Binds and supports organs'),
        it('عضلي', 'Muscular', simple[2], 'Responsible for movement'),
        it('عصبي', 'Nervous', simple[3], 'Carries signals'),
      ],
    },
  };
}
function drawSummary() {
  const form = panel()?.querySelector('#slides-form');
  if (!form) return;
  const o = readContentOptions(form),
    l = getLook(),
    labelOf = (input) =>
      form.querySelector(`input[name=${input}]:checked`)?.closest('label')?.textContent || '';
  const preview = form.querySelector('.studio-canvas'),
    [W, H] = RATIOS[l.ratio];
  preview.width = W;
  preview.height = H;
  drawSlide(preview, sampleSlide(form), '1 / 12', l, themeOf(l), FONTS[l.font]);
  form.querySelector('.studio-summary').innerHTML = [
    form.elements.lang.selectedOptions[0]?.textContent,
    labelOf('format'),
    labelOf('depth'),
    labelOf('tone'),
    labelOf('focus'),
    o.slides >= 5 ? `${o.slides} ${L('سلايد', 'slides')}` : L('طول تلقائي', 'Auto length'),
    labelOf('images'),
    ...o.extras.map((e) => form.querySelector(`input[name=extras][value=${e}]`).closest('label').textContent),
    THEMES[l.theme].name(),
    labelOf('family'),
  ]
    .filter(Boolean)
    .map((t) => `<li>${esc(t)}</li>`)
    .join('');
}
function modelPicker() {
  const models = status.models || [];
  if (!models.length) return '';
  return `<div class="custom-body"><fieldset class="slides-langs"><legend class="sr-only">${L('الموديل', 'Model')}</legend><label class="slides-lang"><input type="radio" name="family" value="auto" checked><span>${L('تلقائي', 'Auto')}</span></label>${models
    .map(
      (m) =>
        `<label class="slides-lang"><input type="radio" name="family" value="${esc(m.id)}"><span>${esc(m.label)}</span></label>`,
    )
    .join(
      '',
    )}</fieldset><p class="slides-small">${L('كل الموديلات مجانية. "تلقائي" بيجرّبهم بالترتيب ده: أول موديل متاح يستحمل طول الملف بيشتغل، ولو زحمة أو وقف بننقل للي بعده. مش بيقارن جودتهم. الصور والصوت والفيديو والملفات المصورة بيقراها Gemini بس.', 'All models are free. Auto tries them in this order: the first one available that can take the file’s length runs, and if it is busy or fails we move to the next. It does not compare their quality. Only Gemini reads images, audio, video and scanned files.')}</p></div>`;
}

export {
  LOOK_KEY,
  MODE_KEY,
  applyRecipe,
  contentPanel,
  countLabel,
  drawSummary,
  getMode,
  modelPicker,
  readContentOptions,
  saveChoices,
  segmented,
  store,
};
