import { L, esc, loadScript } from '/squeeze/core.js';
import { RATIOS, getLook } from '/squeeze/look.js';
import { say } from '/squeeze/page.js';
import { pageText, pagesOf, renderPage } from '/squeeze/viewer.js';

// One slide at a time, full screen. Swiping works through scroll snapping; the buttons and arrow keys move the same strip.
function openPlayer(deck) {
  const look = getLook(),
    pages = pagesOf(deck, look),
    [W, H] = RATIOS[look.ratio],
    rtl = document.documentElement.dir === 'rtl';
  const dialog = document.createElement('dialog');
  dialog.className = 'slide-player';
  dialog.dir = rtl ? 'rtl' : 'ltr';
  dialog.setAttribute('aria-label', deck.title || L('السلايدز', 'Slides'));
  dialog.innerHTML = `<div class="player-strip" tabindex="0">${pages
    .map(
      (page, i) =>
        `<section class="player-slide"><canvas role="img" data-index="${i}" width="${W}" height="${H}" aria-label="${esc(page.cover ? deck.title : pageText(page)).slice(0, 900)}"></canvas></section>`,
    )
    .join(
      '',
    )}</div><div class="player-bar"><button class="button ghost" data-move="-1">${L('السابقة', 'Previous')}</button><span class="player-count" aria-live="polite"></span><button class="button ghost" data-move="1">${L('التالية', 'Next')}</button><button class="button primary" data-close>${L('قفل', 'Close')}</button></div>`;
  document.body.append(dialog);
  const slides = [...dialog.querySelectorAll('.player-slide')],
    strip = dialog.querySelector('.player-strip'),
    count = dialog.querySelector('.player-count');
  let current = 0;
  const show = (i) => {
    current = i;
    count.textContent = `${i + 1} / ${slides.length}`;
  };
  const go = (i) => {
    const next = Math.max(0, Math.min(slides.length - 1, i));
    // Measured on screen, because scroll positions run the other way in right-to-left pages.
    strip.scrollBy({
      left: slides[next].getBoundingClientRect().left - strip.getBoundingClientRect().left,
      behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',
    });
    show(next);
  };
  // This watcher reaches past the screen so the next slides are ready; the counter follows the scroll instead.
  const seen = new IntersectionObserver(
    (entries) =>
      entries.forEach((e) => {
        const canvas = e.target.querySelector('canvas');
        if (!e.isIntersecting || canvas.dataset.done) return;
        canvas.dataset.done = '1';
        const index = Number(canvas.dataset.index);
        renderPage(canvas, deck, pages[index], index, pages.length, look);
      }),
    { root: strip, rootMargin: '0px 100%' },
  );
  let settling;
  strip.addEventListener('scroll', () => {
    clearTimeout(settling);
    settling = setTimeout(() => {
      const middle = strip.getBoundingClientRect().left + strip.clientWidth / 2;
      let best = 0,
        gap = Infinity;
      slides.forEach((slide, i) => {
        const box = slide.getBoundingClientRect(),
          d = Math.abs(box.left + box.width / 2 - middle);
        if (d < gap) {
          gap = d;
          best = i;
        }
      });
      show(best);
    }, 120);
  });
  slides.forEach((slide) => seen.observe(slide));
  dialog
    .querySelectorAll('[data-move]')
    .forEach((b) => (b.onclick = () => go(current + Number(b.dataset.move))));
  dialog.querySelector('[data-close]').onclick = () => dialog.close();
  dialog.addEventListener('keydown', (e) => {
    const forward = rtl ? 'ArrowLeft' : 'ArrowRight',
      back = rtl ? 'ArrowRight' : 'ArrowLeft';
    if (e.key === forward) go(current + 1);
    if (e.key === back) go(current - 1);
  });
  dialog.addEventListener('close', () => {
    seen.disconnect();
    dialog.remove();
  });
  show(0);
  dialog.showModal();
}

const loadJsPdf = () => loadScript('/vendor/jspdf.umd.min.js', () => window.jspdf);
async function downloadPdf(deck, name, button) {
  const label = button.innerHTML;
  button.disabled = true;
  try {
    await loadJsPdf();
    await document.fonts?.ready;
    const look = getLook(),
      pages = pagesOf(deck, look),
      [W, H] = RATIOS[look.ratio],
      orientation = W > H ? 'landscape' : 'portrait';
    const canvas = document.createElement('canvas');
    const pdf = new window.jspdf.jsPDF({ orientation, unit: 'px', format: [W, H], compress: true });
    for (let i = 0; i < pages.length; i += 1) {
      button.textContent = `${i + 1} / ${pages.length}`;
      await renderPage(canvas, deck, pages[i], i, pages.length, look);
      if (i) pdf.addPage([W, H], orientation);
      pdf.addImage(canvas.toDataURL('image/jpeg', 0.88), 'JPEG', 0, 0, W, H);
      // A breath between slides keeps weak phones responsive.
      await new Promise((resolve) => setTimeout(resolve));
    }
    pdf.save(`${String(name).replace(/\.[a-z0-9]+$/i, '')} - ${L('سلايدز', 'slides')}.pdf`);
  } catch {
    say(L('مقدرناش نعمل الـ PDF. جرّب تاني.', 'The PDF could not be made. Try again.'), true);
  }
  button.disabled = false;
  button.innerHTML = label;
}

export { downloadPdf, openPlayer };
