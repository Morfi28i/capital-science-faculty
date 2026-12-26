import { api } from '/squeeze/core.js';
import { themeOf } from '/squeeze/look.js';

const pictures = new Map();
function loadPicture(id) {
  if (!id) return Promise.resolve(null);
  if (!pictures.has(id))
    pictures.set(
      id,
      api(`/image/${encodeURIComponent(id)}`)
        .then(
          ({ src }) =>
            new Promise((resolve) => {
              const img = new Image();
              img.onload = () => resolve(img);
              img.onerror = () => resolve(null);
              img.src = src;
            }),
        )
        .catch(() => null),
    );
  return pictures.get(id);
}
// A drawing with words outside the page or spilling out of their box is worse than a plain diagram, so it is measured
// here and refused. The slide then falls back to its diagram. The server already stripped anything that can run.
export function artLooksRight(svg) {
  const parsed = new DOMParser().parseFromString(svg, 'image/svg+xml').documentElement;
  if (parsed.nodeName !== 'svg') return false;
  const holder = document.createElement('div');
  holder.dir = 'ltr'; // this page is often right-to-left, and an SVG would inherit that while being measured
  holder.style.cssText =
    'position:fixed;left:-20000px;top:0;width:1280px;height:720px;visibility:hidden;contain:strict;direction:ltr';
  parsed.setAttribute('width', '1280');
  parsed.setAttribute('height', '720');
  holder.append(document.importNode(parsed, true));
  document.body.append(holder);
  try {
    const root = holder.firstElementChild,
      page = root.getBoundingClientRect(),
      boxes = [...root.querySelectorAll('rect')]
        .filter((r) => !r.closest('defs,clipPath,pattern,mask,symbol,svg svg')) // a painted scene holds no words
        .map((r) => r.getBoundingClientRect())
        .filter((b) => b.width > 50 && b.height > 24 && b.width < page.width * 0.95);
    let spilling = 0;
    for (const text of root.querySelectorAll('text')) {
      if (text.closest('defs,clipPath,pattern,mask,symbol') || !text.textContent.trim()) continue;
      const t = text.getBoundingClientRect();
      if (
        t.left < page.left - 2 ||
        t.right > page.right + 2 ||
        t.top < page.top - 2 ||
        t.bottom > page.bottom + 2
      )
        return false;
      const cx = (t.left + t.right) / 2,
        cy = (t.top + t.bottom) / 2;
      const home = boxes
        .filter((b) => cx > b.left && cx < b.right && cy > b.top && cy < b.bottom)
        .sort((p, q) => p.width * p.height - q.width * q.height)[0];
      if (home && (t.left < home.left - 6 || t.right > home.right + 6)) spilling += 1;
    }
    return spilling === 0;
  } catch {
    return false;
  } finally {
    holder.remove();
  }
}
// The student's look, applied to a drawn slide. The painted scenes stay as they are, except in black and white; everything
// around them follows the theme, font, layout and text size.
const ART_FONTS = {
  display: 'Arial, Tahoma, sans-serif',
  body: 'Tahoma, Verdana, sans-serif',
  serif: "Georgia, 'Times New Roman', 'Geeza Pro', serif",
};
function dressArt(svg, look, textScale) {
  const scenes = [];
  let out = svg.replace(/<svg x=[\s\S]*?<\/svg>/g, (scene) => {
    scenes.push(scene);
    return `<!--scene${scenes.length - 1}-->`;
  });
  const t = themeOf(look);
  if (look.theme !== 'study') {
    out = out.replace(/(<text\b[^>]*fill=")#(?:fff|ffffff)"/gi, `$1${t.bg}"`);
    const colours = {
      '#0f1e3c': t.ink,
      '#33415c': t.ink,
      '#12907e': t.accent,
      '#2b5cff': t.second,
      '#fbfdff': t.bg,
      '#eef4fa': t.bg,
      '#dbe5f0': t.soft,
      '#ffffff': t.card,
      '#fff': t.card,
      '#14305c': t.accent,
      '#eaf3f7': t.soft,
      '#c9d6e4': t.soft,
      '#fff9e6': t.card,
      '#c99a1c': t.second,
    };
    out = out.replace(/#(?:[0-9a-f]{6}|fff)\b/gi, (c) => colours[c.toLowerCase()] || c);
  }
  if (look.theme === 'mono')
    out = out.replace(/(<feDisplacementMap\b[^>]*\/>)/, '$1<feColorMatrix type="saturate" values="0"/>');
  out = out.replaceAll('Arial, Tahoma, sans-serif', ART_FONTS[look.font]);
  if (textScale !== 1)
    out = out.replace(
      /(<text\b[^>]*font-size=")(\d+(?:\.\d+)?)"/g,
      (_, head, size) => `${head}${(Number(size) * textScale).toFixed(1)}"`,
    );
  // Slides saved before titles were marked start with the same two possible lines.
  if (!out.includes('data-part="title"'))
    out = out.replace(
      /(?:<text x="640" y="(?:62|108)"[^>]*>[^<]*<\/text>)+/,
      (t) => `<g data-part="title">${t}</g>`,
    );
  out = out.replace(/<g data-part="title">([\s\S]*?)<\/g>/, (whole, title) => {
    const rtl = /direction="rtl"/.test(title),
      lastY = Math.max(...[...title.matchAll(/\by="(\d+)"/g)].map((m) => Number(m[1]))),
      firstLine = /font-size="([\d.]+)"[^>]*>([^<]*)</.exec(title),
      width = firstLine ? [...firstLine[2]].length * Number(firstLine[1]) * 0.56 : 1200;
    if (look.layout === 'center')
      return `${whole}<rect x="580" y="${lastY + 10}" width="120" height="5" rx="2.5" fill="${t.accent}"/>`;
    if (look.layout === 'band') {
      const side = title
        .replace(/\bx="640"/g, `x="${rtl ? 1234 : 46}"`)
        .replace(/text-anchor="middle"/g, 'text-anchor="start"');
      return `<rect x="${rtl ? 1262 : 0}" y="0" width="18" height="720" fill="${t.accent}"/>${side}`;
    }
    if (look.layout === 'bigtitle') {
      const grow = Math.min(1.25, 1210 / width);
      return title
        .replace(/font-size="([\d.]+)"/g, (_, size) => `font-size="${(Number(size) * grow).toFixed(1)}"`)
        .replace(/fill="[^"]*"/g, `fill="${t.accent}"`);
    }
    return whole;
  });
  return out.replace(/<!--scene(\d+)-->/g, (_, i) => scenes[Number(i)]);
}
// Bigger text can run out of its place, so the size steps back until the slide measures clean.
export function fittedArt(svg, look) {
  const wanted = Math.min(1.2, Math.max(0.8, look.size / 100));
  for (let scale = wanted; scale > 1; scale = Math.round((scale - 0.05) * 100) / 100) {
    const dressed = dressArt(svg, look, scale);
    if (artLooksRight(dressed)) return dressed;
  }
  return dressArt(svg, look, Math.min(wanted, 1));
}
const rawArts = new Map();
const artImages = new Map();
function loadRawArt(id) {
  if (!rawArts.has(id))
    rawArts.set(
      id,
      api(`/art/${encodeURIComponent(id)}`)
        .then(({ svg }) => (artLooksRight(svg) ? svg : null))
        .catch(() => null),
    );
  return rawArts.get(id);
}
async function loadArt(id, look) {
  const raw = await loadRawArt(id);
  if (!raw) return null;
  const key = `${id}|${look.theme}|${look.font}|${look.layout}|${look.size}`;
  if (!artImages.has(key)) {
    if (artImages.size > 60) artImages.clear();
    artImages.set(
      key,
      new Promise((resolve) => {
        const img = new Image();
        img.onload = () => resolve(img);
        img.onerror = () => resolve(null);
        img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(fittedArt(raw, look))}`;
      }),
    );
  }
  return artImages.get(key);
}

export { loadArt, loadPicture, pictures };
