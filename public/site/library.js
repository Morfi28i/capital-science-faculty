import { loadFailedHtml } from '/site/report.js';
import { observe } from '/site/effects.js';

import { db, loadFailed, lang, t } from '/site/state.js';
import {
  attr,
  card,
  categoryTitle,
  elementBadge,
  esc,
  fileType,
  fileTypes,
  fmt,
  icon,
  safeHref,
  typeLabel,
} from '/site/ui.js';

function collection(key, title, desc = '', files = false) {
  const items = db[key] || [],
    categories = [...new Set(items.map((x) => x.category).filter(Boolean))];
  if (key === 'lectures') return lectureLibrary(title, desc);
  if (loadFailed)
    return `<main class="page section-${key}">${pageHeading(key, title, desc)}${loadFailedHtml()}</main>`;
  return `<main class="page section-${key}">${pageHeading(key, title, desc)}${key === 'advising' ? `<div class="notice">${icon('info')}<p>${t('advisory')}</p></div>` : ''}${key === 'official' ? `<div class="notice warning">${icon('alert')}<p>${t('cohortwarn')}</p></div>` : ''}${items.length ? `${filterRow(categories, items, t('search'))}<h2 class="visually-hidden">${title}</h2><div class="card-grid" id="cards">${items.map(card).join('')}</div><p class="empty-state compact" id="no-results" hidden>${t('noResults')}</p>` : `<div class="empty-state">${icon(files ? 'folder' : 'spark')}<h2>${files ? t('emptyFiles') : t('empty')}</h2><p>${files ? '' : t('made')}</p></div>`}${key === 'official' && db.contacts?.length ? `<section class="contacts"><span class="section-index">STUDENT SUPPORT</span><h2>${t('contacts')}</h2><div class="contact-row">${db.contacts.map((c) => `<a href="tel:${attr(c.phone)}" class="contact-chip"><span class="contact-icon">${icon('phone')}</span><span><b>${esc(c.name)}</b><small dir="ltr">${esc(c.phone)}</small></span></a>`).join('')}</div></section>` : ''}</main>`;
}
function pageHeading(key, title, desc, extra = '') {
  return `<div class="page-heading">${elementBadge(key)}<div><h1 tabindex="-1">${title}</h1><p>${desc}</p>${extra}</div></div>`;
}
function filterRow(categories, items, placeholder) {
  return `<div class="filter-row"><div class="filters" role="group" aria-label="${lang === 'ar' ? 'تصفية حسب التصنيف' : 'Filter by category'}"><button class="filter active" data-filter="all" aria-pressed="true">${t('all')}</button>${categories
    .map((c) => {
      const sample = items.find((x) => x.category === c);
      return `<button class="filter" data-filter="${attr(c)}" aria-pressed="false">${esc(categoryTitle(sample || { category: c }))}</button>`;
    })
    .join(
      '',
    )}</div><label class="search">${icon('search')}<input id="search" type="search" placeholder="${placeholder}" aria-label="${placeholder}"></label></div>`;
}
// One coloured segment per file type, sized by how many files of that type the library holds.
function typeFilters(items) {
  const counts = {};
  for (const item of items) {
    const type = fileType(item);
    if (type) counts[type] = (counts[type] || 0) + 1;
  }
  const types = Object.keys(fileTypes).filter((type) => counts[type]),
    total = types.reduce((sum, type) => sum + counts[type], 0);
  if (!types.length) return '';
  return `<div class="type-panel reveal"><div class="type-mix" role="img" aria-label="${lang === 'ar' ? 'توزيع أنواع الملفات' : 'File types in the library'}">${types.map((type, i) => `<span class="type-${type}" style="--share:${counts[type] / total};--i:${i}" title="${attr(typeLabel(type))} · ${fmt(counts[type])}"></span>`).join('')}</div><div class="type-filters" role="group" aria-label="${lang === 'ar' ? 'تصفية حسب نوع الملف' : 'Filter by file type'}"><button class="type-filter active" type="button" data-type="all" aria-pressed="true">${icon('spark')}<span>${lang === 'ar' ? 'كل الأنواع' : 'All types'}</span><b>${fmt(total)}</b></button>${types.map((type) => `<button class="type-filter type-${type}" type="button" data-type="${type}" aria-pressed="false">${icon(fileTypes[type].icon)}<span>${esc(typeLabel(type))}</span><b>${fmt(counts[type])}</b></button>`).join('')}</div></div>`;
}
// Shown for the moment between opening the library and its data arriving.
const librarySkeleton = () =>
  `<div class="library-skeleton" role="status"><span class="visually-hidden">${lang === 'ar' ? 'بنحمّل ملفات المحاضرات…' : 'Loading lecture files…'}</span>${'<i></i>'.repeat(6)}</div>`;
function lectureLibrary(title, desc) {
  if (loadFailed || db.partial)
    return `<main class="page lecture-library">${pageHeading('lectures', title, desc)}${loadFailed ? loadFailedHtml() : librarySkeleton()}</main>`;
  const items = db.driveFiles || db.lectures || [],
    categories = [...new Set(items.map((x) => x.category).filter(Boolean))];
  return `<main class="page lecture-library">${pageHeading('lectures', title, desc, `<p class="drive-path-note">${icon('drive')} <span>${fmt(items.length)} ${t('indexedItems')} · ${t('flatLibrary')}</span></p>`)}${
    items.length
      ? `${filterRow(categories, items, t('searchFiles'))}${typeFilters(items)}<div id="drive-tree" class="drive-tree"></div>`
      : `<div class="empty-state">${icon('folder')}<h2>${t('emptyFiles')}</h2></div>`
  }</main>`;
}
function setActiveFilter(button) {
  document.querySelectorAll('.filter').forEach((b) => {
    b.classList.toggle('active', b === button);
    b.setAttribute('aria-pressed', String(b === button));
  });
}
function wireFilters() {
  const search = document.querySelector('#search'),
    cards = document.querySelectorAll('.group-card'),
    empty = document.querySelector('#no-results');
  let filter = 'all';
  function apply() {
    const q = (search?.value || '').trim().toLocaleLowerCase();
    let shown = 0;
    cards.forEach((c) => {
      // Compare the raw category stored on the card, not its translated label, so filters work in both languages.
      const match =
        (filter === 'all' || c.dataset.category === filter) && c.textContent.toLocaleLowerCase().includes(q);
      c.classList.toggle('hidden', !match);
      if (match) shown++;
    });
    if (empty) empty.hidden = shown > 0;
  }
  document.querySelectorAll('.filter').forEach(
    (b) =>
      (b.onclick = () => {
        setActiveFilter(b);
        filter = b.dataset.filter;
        apply();
      }),
  );
  search?.addEventListener('input', apply);
}
function driveTitle(x) {
  return lang === 'ar' ? x.title || x.titleAr || x.titleEn : x.titleEn || x.title || x.titleAr;
}
function drivePath(item) {
  return (item.note || '')
    .split(/\s*›\s*/)
    .filter((x) => x && x !== 'المجلد الرئيسي' && x !== 'Year root' && x !== 'مجلد السنة');
}
function driveHierarchy(items) {
  const nodes = items.map((item, index) => ({
      item,
      index,
      parent: null,
      children: [],
    })),
    folders = nodes.filter((n) => n.item.type === 'folder'),
    roots = folders.filter((n) => n.item.note === 'المجلد الرئيسي' || n.item.note === 'Year root');
  const norm = (s) =>
    String(s || '')
      .trim()
      .toLocaleLowerCase();
  // Catalog rows crawled from Drive carry the parent folder ID; use it directly when present.
  const folderById = new Map(
    folders.map((f) => [f.item.id || String(f.item.url || '').match(/folders\/([\w-]+)/)?.[1], f]),
  );
  for (const node of nodes) {
    const byId = node.item.parentId && folderById.get(node.item.parentId);
    if (byId && byId !== node) {
      node.parent = byId;
      byId.children.push(node);
      continue;
    }
    const raw = node.item.note || '';
    if (!raw || raw === 'المجلد الرئيسي' || raw === 'Year root') continue;
    const parts = drivePath(node.item),
      parentName = parts.at(-1) || raw,
      expected = parts.slice(0, -1).map(norm).join('›');
    let candidates = folders.filter(
      (f) =>
        f !== node &&
        f.item.category === node.item.category &&
        [f.item.title, f.item.titleAr, f.item.titleEn].some((title) => norm(title) === norm(parentName)),
    );
    const exact = candidates.filter((f) => drivePath(f.item).map(norm).join('›') === expected);
    if (exact.length) candidates = exact;
    if (!candidates.length && (raw === 'مجلد السنة' || raw === 'داخل مجلد السنة'))
      candidates = roots.filter((f) => f.item.category === node.item.category);
    let parent =
      candidates.filter((f) => f.index < node.index).at(-1) ||
      candidates[0] ||
      roots.find((f) => f.item.category === node.item.category);
    if (parent && parent !== node) {
      node.parent = parent;
      parent.children.push(node);
    }
  }
  return { nodes, roots };
}
function driveFolderCard(node) {
  const item = node.item,
    title = driveTitle(item);
  return `<button class="drive-entry drive-folder-entry reveal" type="button" data-folder-index="${node.index}"><span class="drive-entry-icon">${icon('folder')}</span><span class="drive-entry-copy"><b>${esc(title)}${item.by ? ` <span class="drive-by ${item.by === 'Morfi' ? 'mine' : ''}" dir="ltr">by ${esc(item.by)}</span>` : ''}</b><small>${fmt(node.children.length)} ${lang === 'ar' ? 'عنصر داخل المجلد' : 'items inside'}</small></span>${icon('chevron', 'drive-entry-arrow')}</button>`;
}
function driveCrumbs(node) {
  const chain = [];
  for (let n = node; n; n = n.parent) chain.unshift(n);
  return `<div class="drive-breadcrumbs"><button type="button" data-folder-index="root">${lang === 'ar' ? 'كل السنوات' : 'All years'}</button>${chain.map((n) => `${icon('chevron', 'crumb-sep')}<button type="button" data-folder-index="${n.index}">${esc(driveTitle(n.item))}</button>`).join('')}</div>`;
}
function wireLectureFilters() {
  const items = db.driveFiles || db.lectures || [],
    tree = document.querySelector('#drive-tree'),
    search = document.querySelector('#search');
  // Still loading, or the load failed: there is nothing to filter yet.
  if (!tree) return;
  let filter = 'all',
    query = '',
    current = 'root',
    typeFilter = 'all';
  const hierarchy = driveHierarchy(items);
  for (const node of hierarchy.nodes) node.fileType = fileType(node.item);
  // Each open folder gets its own link (/lectures?folder=<Drive folder ID>), so it can be shared, reloaded
  // and reached with the back button. The Drive ID stays the same when the catalog is rebuilt; indexes do not.
  const folderKey = (n) => n.item.id || String(n.item.url || '').match(/folders\/([\w-]+)/)?.[1] || '';
  const fromUrl = () => {
    const key = new URLSearchParams(location.search).get('folder');
    const node = key && hierarchy.nodes.find((n) => n.item.type === 'folder' && folderKey(n) === key);
    return node ? String(node.index) : 'root';
  };
  const folderUrl = () => {
    const key = current === 'root' ? '' : folderKey(hierarchy.nodes[Number(current)]);
    return key ? `/lectures?folder=${encodeURIComponent(key)}` : '/lectures';
  };
  const syncUrl = (push) => {
    const url = folderUrl();
    if (url !== location.pathname + location.search)
      history[push ? 'pushState' : 'replaceState']({}, '', url);
  };
  current = fromUrl();
  function draw() {
    const selected = hierarchy.nodes.filter((n) => filter === 'all' || n.item.category === filter),
      q = query.trim().toLocaleLowerCase();
    let parent = current === 'root' ? null : hierarchy.nodes[Number(current)];
    if (parent && filter !== 'all' && parent.item.category !== filter) {
      parent = null;
      current = 'root';
    }
    // Folders first, then files, keeping Drive's own order inside each group.
    let entries = (parent ? parent.children : selected.filter((n) => !n.parent)).slice().sort(
      (x, y) =>
        (y.item.type === 'folder') - (x.item.type === 'folder') ||
        // Year roots always appear oldest first: 2024/2025, 2025/2026, 2026/2027.
        (parent ? 0 : String(x.item.category).localeCompare(String(y.item.category))),
    );
    // A search or a file-type filter looks through every folder, not just the open one.
    const typed = typeFilter !== 'all',
      flat = q || typed;
    if (flat)
      entries = hierarchy.nodes.filter(
        (n) =>
          (filter === 'all' || n.item.category === filter) &&
          (!typed || n.fileType === typeFilter) &&
          (!q ||
            `${n.item.title || ''} ${n.item.titleAr || ''} ${n.item.titleEn || ''} ${n.item.note || ''} ${n.item.category || ''}`
              .toLocaleLowerCase()
              .includes(q)),
      );
    if (typed) parent = null;
    // Searching 2,000+ catalog rows can match hundreds of cards; render the first batch to stay responsive.
    const total = entries.length,
      limit = 120;
    if (flat && total > limit) entries = entries.slice(0, limit);
    const searchNote = flat
      ? `<p class="search-count" role="status">${lang === 'ar' ? `${fmt(total)} نتيجة${total > limit ? ` · يظهر أول ${fmt(limit)}، دقّق البحث للمزيد` : ''}` : `${fmt(total)} results${total > limit ? ` · showing the first ${fmt(limit)}, refine your search` : ''}`}</p>`
      : '';
    const crumb = (parent && !typed ? driveCrumbs(parent) : '') + searchNote;
    tree.innerHTML = `${crumb}${parent ? `<div class="drive-current"><span>${lang === 'ar' ? 'محتويات المجلد' : 'Folder contents'}</span><a href="${safeHref(parent.item.url)}" target="_blank" rel="noopener noreferrer">${t('browseDrive')} ${icon('arrow')}</a></div>` : ''}<div class="drive-browser-grid">${entries.map((n) => (n.item.type === 'folder' ? driveFolderCard(n) : card(n.item, n.index))).join('') || `<div class="empty-state compact">${q ? t('noResults') : lang === 'ar' ? 'هذا المجلد فارغ.' : 'This folder is empty.'}</div>`}</div>`;
    observe();
  }
  tree.addEventListener('click', (e) => {
    const button = e.target.closest('[data-folder-index]');
    if (!button) return;
    current = button.dataset.folderIndex;
    if (query) {
      query = '';
      search.value = '';
    }
    syncUrl(true);
    draw();
  });
  document.querySelectorAll('.filter').forEach(
    (b) =>
      (b.onclick = () => {
        setActiveFilter(b);
        filter = b.dataset.filter;
        current = 'root';
        syncUrl(false);
        draw();
      }),
  );
  document.querySelectorAll('.type-filter').forEach(
    (b) =>
      (b.onclick = () => {
        document.querySelectorAll('.type-filter').forEach((x) => {
          x.classList.toggle('active', x === b);
          x.setAttribute('aria-pressed', String(x === b));
        });
        typeFilter = b.dataset.type;
        current = 'root';
        syncUrl(false);
        draw();
      }),
  );
  let searchTimer;
  search?.addEventListener('input', () => {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => {
      query = search.value;
      draw();
    }, 140);
  });
  draw();
}

export { collection, pageHeading, wireFilters, wireLectureFilters };
