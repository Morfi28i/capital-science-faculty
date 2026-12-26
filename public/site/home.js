import { pageHeading } from '/site/library.js';
import { navigate } from '/site/router.js';
import { getProfile } from '/site/session.js';
import { slidesWord } from '/site/shell.js';
import { db, lang, t } from '/site/state.js';
import { esc, fmt, icon, sections } from '/site/ui.js';

// Three tilted orbits with electrons travelling along them (SVG motion paths), and the brand letter as nucleus.
function atom(size = '') {
  const orbit = 'M20 200a180 66 0 1 0 360 0a180 66 0 1 0-360 0';
  const ring = (deg, dur, cls) =>
    `<g transform="rotate(${deg} 200 200)"><ellipse cx="200" cy="200" rx="180" ry="66" class="atom-ring"/><circle r="13" fill="url(#glow-${cls})"><animateMotion dur="${dur}s" repeatCount="indefinite" path="${orbit}"/></circle></g>`;
  // The electron glow is a gradient, not a CSS filter, so the moving dots stay cheap to draw.
  const glow = (cls) =>
    `<radialGradient id="glow-${cls}"><stop offset="0.5" class="atom-electron ${cls}"/><stop offset="0.6" class="atom-electron ${cls}" stop-opacity="0.45"/><stop offset="1" class="atom-electron ${cls}" stop-opacity="0"/></radialGradient>`;
  return `<div class="atom ${size}"><svg viewBox="0 0 400 400" aria-hidden="true"><defs>${glow('gold')}${glow('mint')}</defs>${ring(0, 7, 'gold')}${ring(60, 9, 'mint')}${ring(120, 11, 'gold')}</svg><div class="atom-nucleus"><span>C</span></div></div>`;
}
function atomArt() {
  // Three tilted orbits with electrons; the nucleus carries the brand letter.
  return `<div class="hero-art" aria-hidden="true">${atom()}<div class="float-card float-one"><span class="float-icon">${icon('users')}</span><span><b>${fmt(db.subjects?.length)} ${t('statGroups')}</b><small>${t('latest')}</small></span></div><div class="float-card float-two"><span class="float-icon gold">${icon('shield')}</span><span><b>${t('officialLabel')}</b><small>2026 — 2030</small></span></div></div>`;
}
// Each word of the hero title rises in on its own, one after another.
const words = (text) =>
  text
    .split(' ')
    .map((w, i) => `<span class="word" style="--w:${i}">${esc(w)}</span>`)
    .join(' ');
function home() {
  const stats = [
    [db.subjects?.length, 'statGroups'],
    [db.driveCount || db.driveFiles?.length || db.lectures?.length, 'statFiles'],
    [db.advising?.length, 'statAdvising'],
    [db.official?.length, 'statOfficial'],
  ];
  return `<main class="home"><section class="hero"><div class="hero-copy"><a class="hero-new" href="/slides" data-route="/slides"><span class="new-pill">${lang === 'ar' ? 'جديد' : 'New'}</span>${slidesWord()}${icon('arrow')}</a><div class="eyebrow"><span class="eyebrow-dot"></span>${t('heroTag')}</div><h1 tabindex="-1">${words(t('heroLead'))}<br><span class="hero-accent">${t('heroAccent')}<svg viewBox="0 0 300 18" preserveAspectRatio="none" aria-hidden="true"><path d="M3 13C60 5 140 3 297 9"/></svg></span>.</h1><p>${t('heroCopy')}</p><div class="hero-actions"><a class="button primary" href="/subjects" data-route="/subjects">${t('explore')} ${icon('arrow')}</a><a class="button ghost" href="/lectures" data-route="/lectures">${icon('folder')} ${t('lectures')}</a></div></div>${atomArt()}</section>${slidesHype()}<section class="stats" aria-label="${lang === 'ar' ? 'أرقام الموقع' : 'Site numbers'}">${stats.map(([n, k]) => `<div class="stat reveal"><b data-count="${Number(n) || 0}">${fmt(n)}</b><span>${t(k)}</span></div>`).join('')}</section><section class="home-bottom"><div class="bottom-heading"><span class="section-index">${t('heroKicker')}</span><h2>${t('sectionsTitle')}</h2><p>${t('sectionsCopy')}</p></div><div class="quick-grid">${sections
    .map(
      (s, i) =>
        `<a class="quick-card element-tile reveal" href="${s.path}" data-route="${s.path}" style="--delay:${i * 70}ms"><span class="tile-num">${s.num}</span><span class="tile-icon">${icon(s.icon)}</span><span class="tile-symbol" aria-hidden="true">${s.sym}</span><span class="quick-name">${t(s.key)}<small>${t(s.sub)}</small></span>${icon('arrow', 'quick-arrow')}</a>`,
    )
    .join(
      '',
    )}</div></section><section class="idea-band reveal"><div><span class="section-index">${t('made')}</span><h2>${t('ideaTitle')}</h2><p>${t('ideaCopy')}</p></div><a class="button primary" href="/developer" data-route="/developer">${t('ideaCta')} ${icon('arrow')}</a></section></main>`;
}
// The press: a lecture is squeezed and its slides drop out. It is the one big moment of this feature.
const pressArt = `<div class="press" aria-hidden="true"><span class="press-rod r1"></span><span class="press-rod r2"></span><span class="press-plate"></span><div class="press-stack"><i></i><i></i><i></i><i></i><i></i><i></i></div><span class="press-base"></span><div class="press-drops"><b></b><b></b><b></b></div><div class="press-tray"><span class="press-slide s1"><u></u><i></i><i></i></span><span class="press-slide s2"><u></u><i></i><i></i></span><span class="press-slide s3"><u></u><i></i><i></i></span></div></div>`;
// On the lecture files page, the offer sits right where students pick a file.
function lecturesPromo() {
  const ar = lang === 'ar';
  return `<a class="sq-promo" href="/slides" data-route="/slides"><span class="sq-promo-art" aria-hidden="true"><i></i><i></i><i></i></span><span class="sq-promo-text"><b>${ar ? 'ملف طويل؟ لخصها تجيب عرقها.' : 'A long file? Squeeze it dry.'}</b><small>${ar ? 'نزّل الملف وارفعه هنا، وخده سلايدز بالعربي أو بلغته.' : 'Download the file, upload it here, and get it as slides in Arabic or its own language.'}</small></span>${icon('arrow')}</a>`;
}
// Real slides, drawn once by scripts/render-images.mjs. Drawing them in the browser froze weak phones for seconds.
const gallery = [
  ['study', 'تصنيف الأنسجة الأربعة (Tissues)', 'The four foundational tissues'],
  ['board', 'خطوات حل المعادلة', 'Solving an equation'],
  ['blueprint', 'مقارنة الروابط الكيميائية', 'Comparing chemical bonds'],
  ['lab', 'قوانين نيوتن (Newton)', 'Newton’s laws'],
  ['sunset', 'أهم النقاط', 'Key points'],
  ['ink', 'الخلية النباتية والحيوانية', 'Plant and animal cells'],
];
const galleryRow = (copy) =>
  `<div${copy ? ' aria-hidden="true"' : ''}>${gallery.map(([name, ar, en]) => `<img src="/showcase/${name}-${lang}.webp" alt="${copy ? '' : lang === 'ar' ? ar : en}" width="800" height="450" loading="lazy" decoding="async">`).join('')}</div>`;
function slidesHype() {
  const L = (ar, en) => (lang === 'ar' ? ar : en);
  const steps = [
    [
      L('ارفع المحاضرة', 'Upload the lecture'),
      L(
        'PDF أو Word أو PowerPoint أو صور أو صوت أو فيديو.',
        'PDF, Word, PowerPoint, images, audio or video.',
      ),
    ],
    [
      L('خصّصها على مزاجك', 'Make it yours'),
      L('اللغة والأسلوب والتفصيل والشكل والموديل.', 'Language, tone, detail, look and model.'),
    ],
    [
      L('حمّل السلايدز', 'Download the slides'),
      L('مرسومة ومفصّلة، PDF على جهازك.', 'Drawn and detailed, as a PDF on your device.'),
    ],
  ];
  return `<section class="squeeze" aria-labelledby="squeeze-title"><div class="sq-main"><div class="sq-copy"><span class="new-pill big">${L('جديد في الموقع', 'New on the site')}</span><h2 id="squeeze-title">${slidesWord()}</h2><p class="sq-lead">${L('ابعت المحاضرة، خد السلايدز.', 'Send the lecture. Get the slides.')}</p><p>${L('الذكاء الاصطناعي بيعصر المحاضرة كلها ويطلّعلك أهم ما فيها في سلايدز مفصّلة. مجانًا لطلبة الكلية، ومن غير Drive.', 'AI squeezes the whole lecture and hands you what matters in detailed slides. Free for faculty students, with no Drive involved.')}</p><a class="button primary sq-cta" href="/slides" data-route="/slides">${L('جرّبها دلوقتي', 'Try it now')} ${icon('arrow')}</a></div><div class="sq-stage">${pressArt}</div></div><ol class="sq-steps">${steps.map(([h, d], i) => `<li><b class="sq-num">${fmt(i + 1)}</b><span><strong>${h}</strong><small>${d}</small></span></li>`).join('')}</ol><div class="sq-gallery"><p>${L('شكل السلايدز اللي بتطلع: أمثلة، وانت تختار الثيم والترتيب', 'What the slides look like: samples, and you choose the theme and layout')}</p><div class="sq-gallery-track">${galleryRow()}${galleryRow(true)}</div></div><div class="sq-models" id="sq-models" hidden></div></section>`;
}
// Names the models that really work now; the row stays hidden if there are none.
async function fillHypeModels() {
  const box = document.querySelector('#sq-models');
  if (!box) return;
  try {
    const { models } = await (await fetch('/api/slides-models')).json();
    if (!models?.length || !box.isConnected) return;
    const row = models.map((m) => `<span>${esc(m)}</span>`).join('');
    box.innerHTML = `<p>${lang === 'ar' ? 'شغالة بموديلات مجانية:' : 'Runs on free models:'}</p><div class="sq-track"><div>${row}</div><div aria-hidden="true">${row}</div></div>`;
    box.hidden = false;
  } catch {}
}
function slidesPage() {
  const L = (ar, en) => (lang === 'ar' ? ar : en);
  return `<main class="page slides-page" id="slides-page"><header class="slides-head"><div class="sq-copy"><span class="new-pill big">${L('جديد', 'New')}</span><h1 tabindex="-1">${slidesWord()}</h1><p class="sq-lead">${L('ابعت المحاضرة، خد السلايدز.', 'Send the lecture. Get the slides.')}</p><p>${L('ارفع الملف، واستنى دقايق، وخد السلايدز جاهزة تتحمّل. الملف مش بيتحفظ عندنا ولا على Drive.', 'Upload the file, wait a few minutes, and download your finished slides. The file is not kept with us or on Drive.')}</p></div><div class="slides-head-art" id="slides-press">${pressArt}</div></header><div id="slides-panel"></div></main>`;
}
const slidesContext = () => ({
  lang: () => lang,
  icon,
  esc,
  getProfile,
  navigate,
  openSignup: () => import('/site/onboarding.js').then((m) => m.onboarding(true)),
  pressArt,
});
function notFound() {
  return `<main class="page not-found"><div class="nf-tile" aria-hidden="true"><small>404</small><b>Nf</b><span>Not found</span></div><h1 tabindex="-1">${t('notFoundTitle')}</h1><p>${t('notFoundCopy')}</p><a class="button primary" href="/" data-route="/">${t('backHome')} ${icon('arrow')}</a></main>`;
}
function developer() {
  const tools = ['After Effects', 'Premiere Pro', 'Photoshop', 'Canva'];
  return `<main class="page developer-page">${pageHeading('developer', t('devTitle'), t('devDesc'))}<div class="dev-card"><div class="dev-monogram" aria-hidden="true"><span>M</span><i></i></div><div class="dev-details"><span class="section-index">${t('role')}</span><h2>${t('devName')} · Morfi</h2><p class="dev-lead">${t('devCopy')}</p><dl class="dev-meta"><div><dt>${t('brandLabel')}</dt><dd>Morphine</dd></div><div><dt>${t('locationLabel')}</dt><dd>${t('location')}</dd></div><div><dt>${lang === 'ar' ? 'الخبرة' : 'Experience'}</dt><dd>${t('experience')}</dd></div></dl><p>${t('about')}</p><div class="dev-tools" aria-label="${t('tools')}">${tools.map((x) => `<span>${x}</span>`).join('')}</div><div class="dev-links"><a href="https://morfi28i.github.io/portfolio/" target="_blank" rel="noopener noreferrer">${icon('globe')} ${t('portfolio')}</a><a href="https://wa.me/201009088676" target="_blank" rel="noopener noreferrer">${icon('chat')} ${t('whatsapp')}</a><a href="https://instagram.com/Morfi.28i" target="_blank" rel="noopener noreferrer">${icon('instagram')} ${t('instagram')}</a><a href="mailto:sdyqs0437@gmail.com">${icon('mail')} <span dir="ltr">${t('emailValue')}</span></a></div></div></div><figure class="dev-quote"><span aria-hidden="true">“</span><blockquote>${t('banner')}</blockquote></figure></main>`;
}

export { atom, developer, fillHypeModels, home, lecturesPromo, notFound, slidesContext, slidesPage, words };
