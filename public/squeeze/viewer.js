import { drawCover, drawSlide, footer } from '/slides-draw.js';
import { loadArt, loadPicture } from '/squeeze/art.js';
import { L, api, currentView, esc, icon, setCurrentView } from '/squeeze/core.js';
import { FONTS, RATIOS, getLook, lookPanel, themeOf, wireLook } from '/squeeze/look.js';
import { langNames, panel } from '/squeeze/page.js';
import { downloadPdf, openPlayer } from '/squeeze/player.js';

// ---------- The viewer ----------
async function openJob(id) {
  const { job } = await api(`/jobs/${encodeURIComponent(id)}`);
  setCurrentView({ job, lang: Object.keys(job.decks)[0] });
  drawViewer();
  panel().querySelector('#slides-viewer').scrollIntoView({ behavior: 'smooth', block: 'start' });
}
// The pages of a deck as the student set them up: an optional cover, then the slides.
const pagesOf = (deck, look) => (look.cover ? [{ cover: true }, ...deck.slides] : deck.slides);
const pageText = (slide) =>
  [
    slide.title,
    ...slide.bullets,
    slide.visual?.root,
    ...(slide.visual?.items || []).flatMap((i) => [i.title, i.text]),
    ...(slide.visual?.headers || []),
    ...(slide.visual?.rows || []).flatMap((r) => r.cells || []),
    slide.formula,
    slide.note,
  ]
    .filter(Boolean)
    .join('. ');
const renderCanvas = document.createElement('canvas');
async function renderPage(canvas, deck, page, index, total, look) {
  const [W, H] = RATIOS[look.ratio];
  canvas.width = W;
  canvas.height = H;
  const art = page.artId ? await loadArt(page.artId, look) : null;
  if (art) {
    // Drawn slides are 16:9; on other page shapes they sit centred on the same paper.
    const c = canvas.getContext('2d'),
      r = Math.min(W / art.width, H / art.height),
      theme = themeOf(look);
    c.fillStyle = look.theme === 'study' ? '#f5f7fc' : theme.bg;
    c.fillRect(0, 0, W, H);
    c.drawImage(art, (W - art.width * r) / 2, (H - art.height * r) / 2, art.width * r, art.height * r);
    footer(c, W, H, theme, look, FONTS[look.font], `${index + 1} / ${total}`);
    return;
  }
  if (page.cover) drawCover(canvas, deck, look, themeOf(look), FONTS[look.font]);
  else
    drawSlide(
      canvas,
      page,
      `${index + 1} / ${total}`,
      look,
      themeOf(look),
      FONTS[look.font],
      await loadPicture(page.imageId),
    );
}
// Pages become small images as they scroll near, so a long deck stays light on a weak phone.
let frameWatcher,
  frameRun = 0;
async function paintFrame(img) {
  const run = frameRun,
    view = currentView;
  if (!view?.job || img.dataset.painted === String(run)) return;
  img.dataset.painted = run;
  const look = getLook(),
    deck = view.job.decks[view.lang],
    pages = pagesOf(deck, look),
    index = Number(img.dataset.index);
  await document.fonts?.ready;
  await renderPage(renderCanvas, deck, pages[index], index, pages.length, look);
  if (run === frameRun) img.src = renderCanvas.toDataURL('image/jpeg', 0.82);
}
// Frames are painted one at a time, since they share one canvas.
let paintChain = Promise.resolve();
const queuePaint = (img) => {
  paintChain = paintChain.then(() => paintFrame(img)).catch(() => {});
};
function resetFrames() {
  if (currentView?.job) drawViewer();
}
function drawViewer() {
  const box = panel()?.querySelector('#slides-viewer');
  if (!box || !currentView?.job) return;
  const wasOpen = box.querySelector('.look-panel')?.open;
  const { job, lang: which } = currentView,
    deck = job.decks[which],
    keys = Object.keys(job.decks),
    look = getLook(),
    pages = pagesOf(deck, look),
    [W, H] = RATIOS[look.ratio];
  frameRun += 1;
  frameWatcher?.disconnect();
  const name = (k) =>
    k === 'source' ? L('لغة الملف', 'File language') : langNames().find(([v]) => v === k)?.[1] || k;
  box.innerHTML = `<article class="slides-viewer"><header><div><span class="section-index">${pages.length} ${L('سلايد', 'slides')}</span><h2 dir="auto">${esc(deck.title || job.name)}</h2></div><div class="slides-actions">${
    keys.length > 1
      ? keys
          .map(
            (k) =>
              `<button class="button ${k === which ? 'primary' : 'ghost'}" data-deck="${esc(k)}">${esc(name(k))}</button>`,
          )
          .join('')
      : ''
  }<button class="button ghost" id="slides-play">${L('اعرضها', 'Present')}</button><button class="button primary" id="slides-pdf">${L('حمّل PDF', 'Download PDF')} ${icon('file')}</button></div></header><p class="slides-small">${L('السلايدز معمولة بالذكاء الاصطناعي، والرسومات كمان، فراجعها مع المحاضرة قبل ما تعتمد عليها.', 'These slides and their pictures are AI-made, so check them against the lecture before relying on them.')}${deck.madeWith ? ` · ${esc(deck.madeWith)} (${esc(deck.via || '')})` : ''}</p>${deck.partial ? `<p class="slides-small is-bad" role="status">${L('الموديل ده وقف قبل ما يخلص، فالسلايدز دي مش مغطية المحاضرة كلها. جرّب موديل تاني من «متقدم».', 'This model stopped early, so these slides do not cover the whole lecture. Try another model in Advanced.')}</p>` : ''}${lookPanel(look)}<ol class="slide-frames">${pages
    .map(
      (page, i) =>
        `<li><img data-index="${i}" alt="${esc(page.cover ? deck.title : pageText(page)).slice(0, 900)}" width="${W}" height="${H}" src="data:image/gif;base64,R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw=="></li>`,
    )
    .join('')}</ol></article>`;
  frameWatcher = new IntersectionObserver(
    (entries) =>
      entries.forEach((e) => {
        if (e.isIntersecting) queuePaint(e.target);
      }),
    { rootMargin: '400px 0px' },
  );
  box.querySelectorAll('.slide-frames img').forEach((img) => frameWatcher.observe(img));
  box.querySelectorAll('[data-deck]').forEach(
    (b) =>
      (b.onclick = () => {
        currentView.lang = b.dataset.deck;
        drawViewer();
      }),
  );
  box.querySelector('#slides-pdf').onclick = (e) => downloadPdf(deck, job.name, e.currentTarget);
  box.querySelector('#slides-play').onclick = () => openPlayer(deck);
  wireLook(box.querySelector('.look-body'));
  if (wasOpen) box.querySelector('.look-panel').open = true;
}

export { openJob, pageText, pagesOf, renderPage, resetFrames };
