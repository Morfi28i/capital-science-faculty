import { dict } from '/site/i18n.js';

import { lang, t } from '/site/state.js';

const reduceMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
// Stroke icons drawn on a 24px grid; they inherit currentColor so they follow the theme.
const iconPaths = {
  arrow: '<path d="M7 17 17 7M8 7h9v9"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>',
  moon: '<path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5Z"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
  menu: '<path d="M4 7h16M4 12h16M4 17h10"/>',
  close: '<path d="M6 6l12 12M18 6 6 18"/>',
  users:
    '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c.6-3.6 3.2-5.5 6.5-5.5s5.9 1.9 6.5 5.5"/><path d="M15.5 4.8a3.5 3.5 0 0 1 0 6.4M18 14.7c2 .7 3.2 2.5 3.5 5.3"/>',
  folder:
    '<path d="M3 7.5A1.5 1.5 0 0 1 4.5 6H9l2 2.5h8.5A1.5 1.5 0 0 1 21 10v8.5a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 18.5Z"/>',
  file: '<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8Z"/><path d="M14 3v5h5M9 13h6M9 17h4"/>',
  compass: '<circle cx="12" cy="12" r="9"/><path d="m15.5 8.5-2 5-5 2 2-5Z"/>',
  shield:
    '<path d="M12 3 4.5 6v5.5c0 4.5 3.2 8.4 7.5 9.5 4.3-1.1 7.5-5 7.5-9.5V6Z"/><path d="m9 12 2 2 4-4"/>',
  user: '<circle cx="12" cy="8" r="4"/><path d="M4 21c.8-4.2 4-6.5 8-6.5s7.2 2.3 8 6.5"/>',
  chat: '<path d="M20 11.5a8 8 0 0 1-11.6 7.1L4 20l1.4-4.2A8 8 0 1 1 20 11.5Z"/>',
  facebook:
    '<path d="M14 8h2.5V4.5H14A3.5 3.5 0 0 0 10.5 8v2.5H8V14h2.5v6.5H14V14h2.5l.5-3.5h-3V8.5A.5.5 0 0 1 14 8Z"/>',
  drive: '<path d="M8.5 3.5h7l6 10.5-3.5 6h-12l-3.5-6Z"/><path d="M8.5 3.5 12 10l-6 10M15.5 3.5 9.5 14h12"/>',
  mail: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="m4 7 8 6 8-6"/>',
  bell: '<path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9"/><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0"/>',
  phone:
    '<path d="M5 4h3.5l1.5 4.5-2 1.5a11 11 0 0 0 6 6l1.5-2 4.5 1.5V19a1.5 1.5 0 0 1-1.5 1.5A16.5 16.5 0 0 1 3.5 5.5 1.5 1.5 0 0 1 5 4Z"/>',
  globe: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18"/>',
  instagram:
    '<rect x="3.5" y="3.5" width="17" height="17" rx="5"/><circle cx="12" cy="12" r="4"/><circle cx="17.2" cy="6.8" r=".6" fill="currentColor"/>',
  spark:
    '<path d="M12 3v4M12 17v4M3 12h4M17 12h4M5.6 5.6l2.8 2.8M15.6 15.6l2.8 2.8M5.6 18.4l2.8-2.8M15.6 8.4l2.8-2.8"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8h.01"/>',
  alert: '<path d="M12 3.5 2.5 20h19Z"/><path d="M12 10v4M12 17h.01"/>',
  chevron: '<path d="m9 6 6 6-6 6"/>',
  atom: '<circle cx="12" cy="12" r="1.6" fill="currentColor"/><ellipse cx="12" cy="12" rx="9.5" ry="3.8"/><ellipse cx="12" cy="12" rx="9.5" ry="3.8" transform="rotate(60 12 12)"/><ellipse cx="12" cy="12" rx="9.5" ry="3.8" transform="rotate(120 12 12)"/>',
  refresh: '<path d="M20 12a8 8 0 1 1-2.3-5.7M20 4v5h-5"/>',
  check: '<path d="m5 12.5 4.5 4.5L19 7.5"/>',
  logout: '<path d="M15 4h3a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-3M10 16l-4-4 4-4M6 12h10"/>',
  pdf: '<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8Z"/><path d="M14 3v5h5"/><path d="M8.5 17v-4h1.3a1.2 1.2 0 0 1 0 2.4H8.5M13 13v4h.8a1.6 1.6 0 0 0 1.6-1.6v-.8a1.6 1.6 0 0 0-1.6-1.6Z"/>',
  play: '<circle cx="12" cy="12" r="9"/><path d="m10 8.5 5.5 3.5-5.5 3.5Z" fill="currentColor"/>',
  slides:
    '<rect x="3" y="4" width="18" height="12" rx="1.5"/><path d="M12 16v4M8.5 20h7M7 12.5l3-3 2.5 2 4.5-4"/>',
  doc: '<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8Z"/><path d="M14 3v5h5M8.5 12h7M8.5 15h7M8.5 18h4"/>',
  image:
    '<rect x="3.5" y="4.5" width="17" height="15" rx="2"/><circle cx="9" cy="10" r="1.8"/><path d="m4 18 5.5-5 4 3.5 2.5-2 4 3.5"/>',
  audio: '<path d="M4 10v4M8 7v10M12 4v16M16 8v8M20 11v2"/>',
  code: '<path d="m8.5 7-5 5 5 5M15.5 7l5 5-5 5M13.5 4.5l-3 15"/>',
  translate:
    '<path d="M3.5 5.5h9M8 3.5v2M10.5 5.5c-.8 3.6-3 6.4-6.5 8M6 8.5c1 2.2 2.8 3.9 5 5"/><path d="m12.5 20.5 4-9.5 4 9.5M14 17h5"/>',
  mindmap:
    '<circle cx="12" cy="12" r="2.6"/><circle cx="4.5" cy="6" r="1.8"/><circle cx="19.5" cy="6" r="1.8"/><circle cx="4.5" cy="18" r="1.8"/><circle cx="19.5" cy="18" r="1.8"/><path d="m6 7.2 4 3.2M18 7.2l-4 3.2M6 16.8l4-3.2M18 16.8l-4-3.2"/>',
  deck: '<rect x="6.5" y="3.5" width="14" height="10" rx="1.5"/><path d="M3.5 7.5v10a1.5 1.5 0 0 0 1.5 1.5h12"/><path d="m10.5 10.5 2-2 1.8 1.4 3-3"/>',
  star: '<path d="m12 3.5 2.6 5.3 5.9.9-4.3 4.1 1 5.8L12 16.8l-5.2 2.8 1-5.8-4.3-4.1 5.9-.9Z"/>',
  notes:
    '<rect x="5" y="4" width="14" height="17" rx="2"/><path d="M9 2.5v3M15 2.5v3M8.5 10h7M8.5 13.5h7M8.5 17h4"/>',
};
function icon(name, cls = '') {
  return `<svg class="ico ${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${iconPaths[name] || iconPaths.spark}</svg>`;
}
// The logo: a "C" drawn as an open orbit with a gold electron.
const brandMark = `<svg class="brand-logo" viewBox="0 0 64 64" aria-hidden="true"><rect width="64" height="64" rx="16" class="brand-logo-bg"/><ellipse cx="32" cy="32" rx="22" ry="9" fill="none" class="brand-logo-orbit" stroke-width="2.5" transform="rotate(-32 32 32)"/><path d="M41.5 22.5A13.5 13.5 0 1 0 41.5 41.5" fill="none" class="brand-logo-c" stroke-width="5.5" stroke-linecap="round"/><circle cx="47" cy="17" r="4.5" class="brand-logo-dot"/></svg>`;
function brand(sub = 'STUDENT COMMONS') {
  return `<a class="brand" href="/" data-route="/" aria-label="Capital Science">${brandMark}<span class="brand-text"><span>CAPITAL <b>SCIENCE</b></span><small>${sub}</small></span></a>`;
}
// Each section is presented as an element tile, like a periodic table cell.
const sections = [
  {
    key: 'slidesTool',
    path: '/slides',
    num: '00',
    sym: 'Sq',
    icon: 'spark',
    sub: 'slidesToolSub',
  },
  {
    key: 'subjects',
    path: '/subjects',
    num: '01',
    sym: 'Sg',
    icon: 'users',
    sub: 'groups',
  },
  {
    key: 'lectures',
    path: '/lectures',
    num: '02',
    sym: 'Lf',
    icon: 'folder',
    sub: 'filesSub',
  },
  {
    key: 'advising',
    path: '/advising',
    num: '03',
    sym: 'Ad',
    icon: 'compass',
    sub: 'advisingSub',
  },
  {
    key: 'official',
    path: '/official',
    num: '04',
    sym: 'Og',
    icon: 'shield',
    sub: 'officialLabel',
  },
];
function elementBadge(key) {
  const s = sections.find((x) => x.key === key) || {
    num: key === 'developer' ? '05' : key === 'profile' ? '06' : '00',
    sym: key === 'developer' ? 'Mf' : key === 'profile' ? 'Me' : 'Nf',
  };
  return `<span class="element-badge" aria-hidden="true"><small>${s.num}</small><b>${s.sym}</b></span>`;
}
// Content items store the Arabic title in `title` (and English in `titleEn`), except subject groups,
// which store English in `title` and Arabic in `titleAr`. Resolve both shapes per language.
function itemTitle(item) {
  if (lang === 'ar') return item.titleAr || item.title || item.titleEn || '';
  return item.titleEn || item.title || item.titleAr || '';
}
const categoryEnglish = {
  'مواد عامة': 'Core courses',
  سكاشن: 'Sections',
  موارد: 'Resources',
  'الإرشاد الأكاديمي': 'Academic advising',
  'جروبات الدفعة الرسمية': 'Official cohort groups',
  'جروبات الشعب': 'Department groups',
  'صفحات رسمية': 'Official pages',
  'دفعة 2024/2025': 'Class of 2024/25',
  'دفعة 2025/2026': 'Class of 2025/26',
  'دفعة 2026/2027': 'Class of 2026/27',
};
const fmt = (n) => Number(n || 0).toLocaleString(lang === 'ar' ? 'ar-EG' : 'en-US');
const avatars = Array.from({ length: 10 }, (_, i) => ({
  id: `art-${String(i + 1).padStart(2, '0')}`,
  // New file names so browsers don't keep showing the older cached drawings.
  src: `/avatars/sci-${String(i + 1).padStart(2, '0')}.svg`,
  name: dict.ar.avatarNames[i],
}));
const defaultAvatar = { male: 'art-01', female: 'art-01', other: 'art-01' };
// Profiles saved before the redraw still point at art-NN; show the same slot's new drawing.
const avatarSrc = (picture) =>
  String(picture || '').replace(/\/avatars\/art-(\d\d)\.svg$/, '/avatars/sci-$1.svg');
const avatarForGender = (gender) =>
  avatars.find((a) => a.id === defaultAvatar[gender])?.src || avatars[4].src;
function avatarGallery(selected = '') {
  return `<fieldset class="avatar-picker"><legend>${t('chooseAvatar')}</legend><div class="avatar-grid">${avatars.map((a, i) => `<label class="avatar-option"><input type="radio" name="avatar-choice" value="${a.src}" ${selected === a.src ? 'checked' : ''}><img src="${a.src}" alt="${t('avatarAlt')} ${i + 1}" loading="lazy"><span>${esc(lang === 'ar' ? a.name : dict.en.avatarNames[i])}</span></label>`).join('')}</div></fieldset>`;
}
function categoryTitle(item) {
  return lang === 'ar'
    ? item.categoryAr || item.category || t('all')
    : item.categoryEn ||
        categoryEnglish[item.category] ||
        categoryEnglish[item.categoryAr] ||
        item.category ||
        t('all');
}
function cardNote(item) {
  const note = lang === 'en' && item.noteEn ? item.noteEn : item.note;
  if (!note) return '';
  if (note === 'المجلد الرئيسي' || note === 'Year root')
    return lang === 'ar' ? 'المجلد الرئيسي' : 'Year root';
  // Drive catalog notes are folder paths; notes on regular groups are plain descriptions.
  return item.type ? `${lang === 'ar' ? 'داخل: ' : 'In: '}${note}` : note;
}
function kindIcon(item) {
  if (item.type === 'folder') return 'folder';
  if (item.kind === 'facebook') return 'facebook';
  if (item.kind === 'drive' || item.file) return item.kind === 'drive' && !item.type ? 'drive' : 'file';
  return 'chat';
}
// Every kind of file gets its own colour, icon, icon shape and label. Study aids made from a book are
// recognised by their name; everything else by its Drive file type, or its extension for older rows.
const fileTypes = {
  translation: { icon: 'translate', ar: 'ترجمة', en: 'Translation' },
  mindmap: { icon: 'mindmap', ar: 'خريطة ذهنية', en: 'Mind map' },
  deck: { icon: 'deck', ar: 'سلايدز ملخص', en: 'Summary deck' },
  keypoints: { icon: 'star', ar: 'أهم النقاط', en: 'Key points' },
  summary: { icon: 'notes', ar: 'ملخص', en: 'Summary' },
  pdf: { icon: 'pdf', ar: 'PDF', en: 'PDF' },
  video: { icon: 'play', ar: 'فيديو', en: 'Video', action: ['شاهد الفيديو', 'Watch'] },
  slides: { icon: 'slides', ar: 'عرض تقديمي', en: 'Slides' },
  doc: { icon: 'doc', ar: 'مستند', en: 'Document' },
  image: { icon: 'image', ar: 'صورة', en: 'Image', action: ['اعرض الصورة', 'View'] },
  audio: { icon: 'audio', ar: 'تسجيل صوتي', en: 'Audio', action: ['اسمع', 'Listen'] },
  code: { icon: 'code', ar: 'كود', en: 'Code' },
  file: { icon: 'file', ar: 'ملف', en: 'File' },
};
function fileType(item) {
  if (!item.file) return '';
  const name = `${item.title || ''} ${item.titleAr || ''}`,
    mime = item.mime || '',
    ext = (name.trim().match(/\.(\w{2,5})$/)?.[1] || '').toLowerCase(),
    pdf = mime === 'application/pdf' || ext === 'pdf';
  if (pdf && /ترجمة|translation/i.test(name)) return 'translation';
  if (pdf && /خريطة ذهنية|mind ?map/i.test(name)) return 'mindmap';
  if (pdf && /سلايدز|slide ?deck/i.test(name)) return 'deck';
  if (pdf && /أهم النقاط|key ?points/i.test(name)) return 'keypoints';
  if (pdf && /ملخص|summary/i.test(name)) return 'summary';
  if (mime.startsWith('video/') || /^(mp4|mov|mkv|webm|3gp|avi)$/.test(ext)) return 'video';
  if (mime.startsWith('audio/') || /^(mp3|m4a|wav|ogg)$/.test(ext)) return 'audio';
  if (mime.startsWith('image/') || /^(jpe?g|png|gif|webp|heic)$/.test(ext)) return 'image';
  if (/presentation|powerpoint/.test(mime) || /^(pptx?|key)$/.test(ext)) return 'slides';
  if (pdf) return 'pdf';
  if (/document|msword|text\/plain|rtf/.test(mime) || /^(docx?|txt|rtf)$/.test(ext)) return 'doc';
  if (/python|javascript|html|json/.test(mime) || /^(py|js|html|cpp|java|json|m)$/.test(ext)) return 'code';
  return 'file';
}
const typeLabel = (type) => (lang === 'ar' ? fileTypes[type].ar : fileTypes[type].en);
const safeHref = (u) => (/^https?:\/\//i.test(String(u || '')) ? attr(u) : '#');
function card(item, i) {
  const title = itemTitle(item),
    isFolder = item.type === 'folder',
    note = cardNote(item),
    type = fileType(item),
    action = type && fileTypes[type].action ? fileTypes[type].action[lang === 'ar' ? 0 : 1] : '';
  return `<article class="group-card reveal kind-${attr(item.kind || 'link')}${type ? ` type-card type-${type}` : ''}" data-category="${attr(item.category || '')}" style="--delay:${Math.min(i % 6, 5) * 50}ms"><div class="card-top"><span class="card-icon">${icon(type ? fileTypes[type].icon : kindIcon(item))}</span>${type ? `<span class="type-badge">${esc(typeLabel(type))}</span>` : ''}<span class="card-category">${esc(categoryTitle(item))}</span></div><h3>${esc(title)}</h3>${note ? `<p>${esc(note)}</p>` : ''}<a class="card-link" href="${safeHref(item.url)}" target="_blank" rel="noopener noreferrer">${action || (item.file ? t('download') : isFolder ? t('browseDrive') : t('open'))} ${icon('arrow')}<span class="visually-hidden"> · ${esc(title)}</span></a></article>`;
}
function esc(s = '') {
  return String(s).replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
  );
}
function attr(s = '') {
  return esc(s);
}
function showToast(message) {
  document.querySelector('.toast')?.remove();
  const node = document.createElement('div');
  node.className = 'toast';
  node.setAttribute('role', 'status');
  node.textContent = message;
  document.body.append(node);
  setTimeout(() => node.remove(), 3200);
}

export {
  attr,
  avatarForGender,
  avatarGallery,
  avatarSrc,
  avatars,
  brand,
  card,
  categoryTitle,
  elementBadge,
  esc,
  fileType,
  fileTypes,
  fmt,
  icon,
  reduceMotion,
  safeHref,
  sections,
  showToast,
  typeLabel,
};
