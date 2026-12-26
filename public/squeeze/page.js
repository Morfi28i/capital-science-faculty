import {
  L,
  MAX_READ_BYTES,
  MIN_TEXT_CHARS,
  api,
  auth,
  busyUpload,
  consentInner,
  ctx,
  esc,
  icon,
  pollTimer,
  root,
  saveConsent,
  setBusyUpload,
  setCtx,
  setCurrentView,
  setRoot,
  setStatus,
  status,
  uploadBase,
} from '/squeeze/core.js';
import { extOf, fail, readAnyFile } from '/squeeze/files.js';
import { refreshJobs } from '/squeeze/jobs.js';
import { getLook, lookBody, wireLook } from '/squeeze/look.js';
import { notifyPanel, wireNotify } from '/squeeze/notify.js';
import {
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
} from '/squeeze/options.js';
import { resetFrames } from '/squeeze/viewer.js';

// ---------- The page ----------
export async function mountSlides(context) {
  setCtx(context);
  setRoot(document.querySelector('#slides-page'));
  if (!root) return;
  clearTimeout(pollTimer);
  setCurrentView(null);
  if (!ctx.getProfile()) return drawGuest();
  drawLoading();
  try {
    setStatus(await api('/status'));
  } catch (error) {
    if (error.status === 401) return drawGuest(true);
    return drawProblem(
      L('السيرفر بيصحى… جرّب تاني بعد نص دقيقة.', 'The server is waking up. Try again in half a minute.'),
    );
  }
  draw();
}
const panel = () => root?.querySelector('#slides-panel');
const setPress = (state) => {
  const press = root?.querySelector('#slides-press .press');
  if (press) press.dataset.state = state;
};
const stepNames = () => [
  L('قراءة الملف', 'Reading the file'),
  L('الإرسال', 'Sending'),
  L('كتابة السلايدز', 'Writing the slides'),
  L('جاهزة', 'Ready'),
];
function setStep(n) {
  const box = panel()?.querySelector('#slides-steps');
  if (!box) return;
  box.hidden = n < 0;
  box.querySelectorAll('li').forEach((li, i) => {
    li.classList.toggle('done', i < n);
    li.classList.toggle('now', i === n);
    if (i === n) li.setAttribute('aria-current', 'step');
    else li.removeAttribute('aria-current');
  });
  setPress(n < 0 ? 'idle' : n >= 3 ? 'done' : 'working');
}
function drawLoading() {
  panel().innerHTML = `<div class="slides-card slides-loading" role="status"><span class="spinner"></span>${L('بنجهّز…', 'Getting ready…')}</div>`;
}
function drawProblem(text) {
  panel().innerHTML = `<div class="slides-card"><p role="alert">${esc(text)}</p><button class="button ghost" id="slides-retry">${L('حاول تاني', 'Try again')}</button></div>`;
  panel().querySelector('#slides-retry').onclick = () => mountSlides(ctx);
}
function drawGuest(expired) {
  panel().innerHTML = `<div class="slides-card slides-locked"><span class="lock-mark">${lockIcon()}</span><h2>${expired ? L('سجّل دخولك تاني', 'Please sign in again') : L('سجّل الأول وجرّبها', 'Sign up to try it')}</h2><p>${L('الخدمة مجانية لطلبة الكلية، ومحتاجة ملف طلابي بس.', 'It is free for students of the faculty. You only need a student profile.')}</p><button class="button primary" id="slides-signup">${L('سجّل دلوقتي', 'Sign up now')} ${icon('arrow')}</button></div>`;
  panel().querySelector('#slides-signup').onclick = () => ctx.openSignup();
}
const lockIcon = () =>
  `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/></svg>`;
function draw() {
  if (!root?.isConnected) return;
  if (!status.available)
    return (panel().innerHTML = `<div class="slides-card slides-locked"><span class="lock-mark">${lockIcon()}</span><h2>${L('الخدمة متوقفة شوية', 'The service is paused for now')}</h2><p>${esc(status.message || L('هترجع قريب. باقي الموقع شغال عادي.', 'It will be back soon. The rest of the site works as usual.'))}</p></div>`);
  if (status.consent?.choice !== 'yes' || status.consent.version < status.consentVersion) return drawLocked();
  drawWorkspace();
}
function drawLocked() {
  panel().innerHTML = `<div class="slides-card slides-locked reveal-in"><span class="lock-mark">${lockIcon()}</span>${consentInner()}<p class="slides-small slides-refused" hidden>${L('تمام، مفيش مشكلة. باقي الموقع شغال عادي، والتاب ده هيفضل مقفول لحد ما توافق.', 'That is fine. The rest of the site works as usual, and this tab stays locked until you agree.')}</p></div>`;
  panel()
    .querySelectorAll('[data-consent]')
    .forEach((b) => {
      b.onclick = async () => {
        b.disabled = true;
        try {
          await saveConsent(b.dataset.consent);
          if (b.dataset.consent === 'yes') return draw();
          panel().querySelector('.slides-refused').hidden = false;
        } catch {
          ctx.toast?.(L('حصلت مشكلة، جرّب تاني.', 'Something went wrong, try again.'));
        }
        b.disabled = false;
      };
    });
}
// The student can leave it on Auto, which moves to the next free model when one is busy, or pick a model.
const langNames = () => [
  ['source', L('لغة الملف', 'File language')],
  ['ar', L('عربي', 'Arabic')],
  ['en', L('إنجليزي', 'English')],
  ['both', L('لغة الملف + عربي', 'File language + Arabic')],
  ['fr', 'Français'],
  ['de', 'Deutsch'],
  ['es', 'Español'],
  ['it', 'Italiano'],
  ['pt', 'Português'],
  ['tr', 'Türkçe'],
  ['ru', 'Русский'],
  ['zh', '中文'],
  ['ja', '日本語'],
  ['ko', '한국어'],
  ['hi', 'हिन्दी'],
  ['ur', 'اردو'],
  ['fa', 'فارسی'],
  ['id', 'Indonesia'],
];
function drawWorkspace() {
  const tabs = [
    ['file', L('الملف', 'File')],
    ['content', L('المحتوى', 'Content')],
    ['look', L('الشكل', 'Look')],
    ['model', L('الموديل', 'Model')],
  ];
  const look = getLook();
  const mode = getMode();
  panel().innerHTML = `<div class="mode-switch" role="radiogroup" aria-label="${L('طريقة العمل', 'How to work')}"><label><input type="radio" name="slides-mode" value="simple" ${mode === 'simple' ? 'checked' : ''}><span><b>${L('بسيط', 'Simple')}</b><small>${L('ارفع الملف ودوس، والباقي علينا', 'Upload and go, we handle the rest')}</small></span></label><label><input type="radio" name="slides-mode" value="advanced" ${mode === 'advanced' ? 'checked' : ''}><span><b>${L('متقدم', 'Advanced')}</b><small>${L('خصّص كل حاجة بنفسك', 'Customize everything yourself')}</small></span></label></div><form class="studio" id="slides-form" data-mode="${mode}"><div class="studio-main"><p class="simple-note">${L('الأساسيات بس. عايز تخصّص أكتر؟ افتح «متقدم».', 'Just the basics. Want more control? Open Advanced.')}</p><div class="studio-tabs" role="tablist" aria-label="${L('خطوات التجهيز', 'Setup')}">${tabs
    .map(
      ([id, t], i) =>
        `<button type="button" role="tab" id="tab-${id}" aria-controls="pane-${id}" aria-selected="${i === 0}" tabindex="${i === 0 ? 0 : -1}">${t}</button>`,
    )
    .join(
      '',
    )}</div><section class="studio-pane" role="tabpanel" id="pane-file" aria-labelledby="tab-file"><label class="slides-drop" id="slides-drop"><input type="file" id="slides-file" required><span class="drop-icon">${icon('file')}</span><b id="slides-file-name">${L('اختار ملف المحاضرة', 'Choose your lecture file')}</b><small>${L('PDF وWord وPowerPoint وExcel وEPUB ونص: لحد 1 جيجا. صور وصوت وفيديو: لحد 500 ميجا. PDF مصوّر: لحد 50 ميجا.', 'PDF, Word, PowerPoint, Excel, EPUB and text: up to 1 GB. Images, audio and video: up to 500 MB. Scanned PDF: up to 50 MB.')}</small></label><div class="simple-only">${segmented(
    'simpleLang',
    L('اللغة', 'Language'),
    [
      ['both', L('لغة الملف + عربي', 'File language + Arabic')],
      ['source', L('لغة الملف بس', 'File language only')],
      ['ar', L('عربي بس', 'Arabic only')],
    ],
    'both',
  )}${segmented(
    'simpleFormat',
    L('النوع', 'Type'),
    [
      ['detailed', L('سلايدز مفصّلة', 'Detailed slides')],
      ['presenter', L('شرائح للمقدّم', 'Presenter slides')],
    ],
    'detailed',
  )}</div><label class="custom-text">${L('لغة السلايدز', 'Slides language')}<select name="lang">${langNames()
    .map(([v, t]) => `<option value="${v}">${t}</option>`)
    .join(
      '',
    )}</select></label></section><section class="studio-pane" role="tabpanel" id="pane-content" aria-labelledby="tab-content" hidden>${contentPanel()}</section><section class="studio-pane" role="tabpanel" id="pane-look" aria-labelledby="tab-look" hidden>${lookBody(look)}</section><section class="studio-pane" role="tabpanel" id="pane-model" aria-labelledby="tab-model" hidden>${modelPicker()}</section><div class="studio-go"><button class="button primary" id="slides-go" type="submit">${L('اعصرها سلايدز', 'Squeeze it into slides')} ${icon('arrow')}</button>${notifyPanel()}<ol class="slides-steps" id="slides-steps" hidden>${stepNames()
    .map((n) => `<li>${n}</li>`)
    .join(
      '',
    )}</ol><div class="slides-progress" id="slides-progress" hidden><span></span></div><p class="slides-small" id="slides-msg" role="status" aria-live="polite">${L(`عندك ${status.perStudentDaily} محاضرات جديدة في اليوم، والمحاضرة اللي اتعملت بنفس الإعدادات قبل كده بتطلع فورًا ومش بتتحسب.`, `You get ${status.perStudentDaily} new lectures a day. A lecture already made with the same settings comes back instantly and does not count.`)}</p></div></div><aside class="studio-side" aria-label="${L('معاينة', 'Preview')}"><p class="studio-side-title">${L('معاينة الشكل', 'Look preview')}<small>${L('مثال، مش من ملفك', 'A sample, not from your file')}</small></p><canvas class="studio-canvas" role="img" aria-label="${L('معاينة شكل السلايد', 'Preview of the slide look')}"></canvas><ul class="studio-summary"></ul></aside></form><section class="slides-history" id="slides-history" aria-label="${L('سلايداتي', 'My slides')}"></section><div id="slides-viewer"></div><p class="slides-revoke"><button class="link-btn" id="slides-revoke">${L('إلغاء الموافقة', 'Withdraw my agreement')}</button></p>`;
  panel()
    .querySelectorAll('input[name=slides-mode]')
    .forEach((r) => {
      r.onchange = () => {
        try {
          localStorage.setItem(MODE_KEY, r.value);
        } catch {}
        drawWorkspace();
        resetFrames();
      };
    });
  const form = panel().querySelector('#slides-form'),
    file = form.querySelector('#slides-file'),
    name = form.querySelector('#slides-file-name'),
    drop = form.querySelector('#slides-drop');
  file.onchange = () => {
    name.textContent = file.files[0]?.name || L('اختار ملف المحاضرة', 'Choose your lecture file');
    drop.classList.toggle('has-file', Boolean(file.files[0]));
    checkFile(file.files[0]);
  };
  ['dragenter', 'dragover'].forEach((ev) =>
    drop.addEventListener(ev, (e) => {
      e.preventDefault();
      drop.classList.add('drag');
    }),
  );
  ['dragleave', 'drop'].forEach((ev) => drop.addEventListener(ev, () => drop.classList.remove('drag')));
  drop.addEventListener('drop', (e) => {
    e.preventDefault();
    if (e.dataTransfer.files.length) {
      file.files = e.dataTransfer.files;
      file.onchange();
    }
  });
  const tabButtons = [...form.querySelectorAll('[role=tab]')];
  const openTab = (button, focus) => {
    tabButtons.forEach((b) => {
      const on = b === button;
      b.setAttribute('aria-selected', on);
      b.tabIndex = on ? 0 : -1;
      form.querySelector(`#${b.getAttribute('aria-controls')}`).hidden = !on;
    });
    if (focus) button.focus();
  };
  tabButtons.forEach((b, i) => {
    b.onclick = () => openTab(b);
    b.onkeydown = (e) => {
      const rtl = document.documentElement.dir === 'rtl';
      const step = e.key === 'ArrowLeft' ? (rtl ? 1 : -1) : e.key === 'ArrowRight' ? (rtl ? -1 : 1) : 0;
      if (step) openTab(tabButtons[(i + step + tabButtons.length) % tabButtons.length], true);
    };
  });
  form.onsubmit = submit;
  wireNotify(form);
  form.elements.lang.addEventListener('change', drawSummary);
  form.querySelectorAll('[data-recipe]').forEach(
    (b) =>
      (b.onclick = () => {
        applyRecipe(form, b.dataset.recipe);
        drawSummary();
      }),
  );
  form.querySelector('input[name=slides]').oninput = (e) => {
    form.querySelector('#slides-count-now').textContent = countLabel(e.target.value);
    drawSummary();
  };
  ['drawing', 'format', 'images', 'depth', 'tone', 'focus', 'family', 'extras'].forEach((n) =>
    form.querySelectorAll(`input[name=${n}]`).forEach((i) => i.addEventListener('change', drawSummary)),
  );
  wireLook(form.querySelector('.look-body'));
  drawSummary();
  panel().querySelector('#slides-revoke').onclick = async () => {
    await saveConsent('no');
    draw();
  };
  refreshJobs();
}
const say = (text, bad) => {
  const m = panel()?.querySelector('#slides-msg');
  if (!m) return;
  m.textContent = text;
  m.classList.toggle('is-bad', Boolean(bad));
};
function checkFile(f) {
  if (!f) return false;
  if (f.size > MAX_READ_BYTES) {
    say(
      L(
        `الملف ${Math.ceil(f.size / 1048576)} ميجا، وده أكبر من الحد. قسّمه وجرّب تاني.`,
        `This file is ${Math.ceil(f.size / 1048576)} MB, which is over the limit. Split it and try again.`,
      ),
      true,
    );
    return false;
  }
  say('');
  return true;
}
const uploadErrors = () => ({
  consent: L('لازم توافق الأول.', 'Please agree first.'),
  paused: L('الخدمة متوقفة شوية.', 'The service is paused for now.'),
  inprogress: L(
    'عندك محاضرة لسه بتتعمل. استنى تخلص الأول.',
    'One of your lectures is still in progress. Wait for it first.',
  ),
  toolarge: L('الملف أكبر من الحد المسموح.', 'The file is over the limit.'),
  notpdf: L('الملف ده مش PDF حقيقي.', 'This is not a real PDF file.'),
  needtext: L(
    'الملف ده صور أو صوت أو فيديو، والموديل ده بيقرا نص بس. اختار Gemini أو تلقائي.',
    'This file is images, audio or video and this model only reads text. Choose Gemini or Auto.',
  ),
  scanbig: L(
    'الملف أكبر من الحد: PDF المصوّر لحد 50 ميجا، والصور والصوت والفيديو لحد 500 ميجا. صغّره وجرّب تاني.',
    'The file is over the limit: 50 MB for a scanned PDF, 500 MB for images, audio and video. Compress it and try again.',
  ),
  noseeing: L(
    'الملفات دي بيقراها Gemini بس، وهو مش متاح دلوقتي. جرّب ملف فيه نص.',
    'Only Gemini reads these files and it is not available now. Try a file with text.',
  ),
  oldoffice: L(
    'الصيغة القديمة دي مش بتتقرا. افتحه واحفظه docx أو pptx أو xlsx.',
    'This old format cannot be read. Open it and save it as docx, pptx or xlsx.',
  ),
  unknown: L(
    'الصيغة دي مش معروفة. جرّب PDF أو Word أو PowerPoint.',
    'This format is not recognised. Try PDF, Word or PowerPoint.',
  ),
  toolong: L(
    'الملف أطول من اللي الموديل ده يستحمله. اختار "تلقائي" أو قسّم الملف.',
    'This file is too long for this model. Choose Auto or split the file.',
  ),
  notext: L('مفيش نص كفاية في الملف.', 'There is not enough text in this file.'),
  nomodel: L('الموديل ده مش متاح دلوقتي. اختار غيره.', 'This model is not available now. Choose another.'),
  badpdf: L(
    'مقدرناش نفتح الملف. اتأكد إنه سليم ومن غير باسورد.',
    'We could not open this file. Make sure it is valid and has no password.',
  ),
  studentlimit: L('خلصت محاضرات النهارده. جرّب بكرة.', 'You have used today’s lectures. Try again tomorrow.'),
  busy: L('الخدمة زحمة دلوقتي، جرّب بعد شوية.', 'The service is busy. Try again in a while.'),
  blocked: L('الخدمة متوقفة شوية.', 'The service is paused for now.'),
});
async function uploadFile(f, mime, lang, bar, options) {
  const { slidesToken } = await auth();
  const token = await slidesToken();
  const query = new URLSearchParams({
    lang,
    name: f.name,
    family: 'gemini',
    options: JSON.stringify(options),
  });
  return new Promise((resolve, reject) => {
    const x = new XMLHttpRequest();
    x.open('POST', `${uploadBase()}/api/firebase/slides/upload?${query}`);
    x.setRequestHeader('Authorization', `Bearer ${token}`);
    x.setRequestHeader('Content-Type', mime);
    x.upload.onprogress = (ev) => {
      if (ev.lengthComputable) bar.firstElementChild.style.width = `${(ev.loaded / ev.total) * 100}%`;
    };
    x.onload = () => {
      let r = {};
      try {
        r = JSON.parse(x.responseText);
      } catch {}
      if (x.status === 200) resolve(r.id);
      else reject(Object.assign(new Error(r.code || 'upload'), { code: r.code }));
    };
    x.onerror = () => reject(new Error('network'));
    x.send(f);
  });
}
async function submit(e) {
  e.preventDefault();
  if (busyUpload) return;
  const form = e.target,
    f = form.querySelector('#slides-file').files[0];
  if (!checkFile(f)) return;
  const go = form.querySelector('#slides-go'),
    bar = form.querySelector('#slides-progress');
  setBusyUpload(true);
  go.disabled = true;
  bar.hidden = false;
  try {
    const simple = getMode() === 'simple',
      lang = simple ? form.elements.simpleLang.value : form.elements.lang.value,
      family = simple ? 'auto' : form.elements.family?.value || 'auto';
    let id,
      notice = '';
    setStep(0);
    const options = readContentOptions(form);
    if (!simple) saveChoices(form);
    // Gemini reads a PDF itself, which keeps equations and figures. Every other model gets the text only.
    const wholePdf = family === 'gemini' && extOf(f.name) === 'pdf' && f.size <= status.maxBytes;
    let got = wholePdf ? { upload: 'application/pdf' } : null;
    if (!got) {
      say(L('بنقرا الملف…', 'Reading the file…'));
      got = await readAnyFile(f, (done, total) => {
        bar.firstElementChild.style.width = `${(done / total) * 100}%`;
      });
    }
    const canSeeFiles =
      (status.models || []).some((m) => m.pdf) && (family === 'auto' || family === 'gemini');
    const useUpload = got.text === undefined || (got.sparse && canSeeFiles && f.size <= status.maxBytes);
    if (useUpload) {
      if (!canSeeFiles) throw fail((status.models || []).some((m) => m.pdf) ? 'needtext' : 'noseeing');
      if (f.size > (got.upload === 'application/pdf' ? status.maxBytes : status.maxMediaBytes))
        throw fail('scanbig');
      setStep(1);
      say(L('بنرفع الملف…', 'Uploading…'));
      id = await uploadFile(f, got.upload, lang, bar, options);
    } else {
      if (got.text.length < MIN_TEXT_CHARS) throw fail('notext');
      setStep(1);
      // Slides from a mostly-image PDF would miss what is in the pictures, so the student is told.
      const partial = got.sparse;
      say(L('بنبعت المحتوى…', 'Sending the content…'));
      id = (
        await api('/text', { method: 'POST', body: { text: got.text, name: f.name, lang, family, options } })
      ).id;
      if (partial)
        notice = L(
          'الملف ده أغلبه صور، فالسلايدز هتغطي النص اللي فيه بس. للأفضل صغّره لأقل من 50 ميجا واختار تلقائي أو Gemini.',
          'This file is mostly images, so the slides cover only its text. For better slides, compress it under 50 MB and choose Auto or Gemini.',
        );
    }
    setStep(2);
    say(L('وصل! بنعمل السلايدز…', 'Received! Making your slides…'));
    form.querySelector('#slides-file').value = '';
    form.querySelector('#slides-file-name').textContent = L('اختار ملف المحاضرة', 'Choose your lecture file');
    form.querySelector('#slides-drop').classList.remove('has-file');
    await refreshJobs(id);
    if (notice) say(notice, true);
  } catch (error) {
    setStep(-1);
    say(
      uploadErrors()[error.code] ||
        L(
          'النت قطع أو حصلت مشكلة. جرّب تاني، ومش هتتحسب عليك.',
          'The upload failed. Try again; it will not count.',
        ),
      true,
    );
  } finally {
    setBusyUpload(false);
    go.disabled = false;
    bar.hidden = true;
    bar.firstElementChild.style.width = '0';
  }
}

export { langNames, panel, say, setStep };
