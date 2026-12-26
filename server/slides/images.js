import { composeSlide, composeTable, parseScenes, refinePrompt, scenePrompt } from './art.js';
import { GEMINI, countUsage, keyCount, list, mock, providerReady } from './core.js';
import { geminiKey, modelError } from './models.js';
import { IMAGES, optionsKey, readOptions } from './prompt.js';
import { resting, routeKey } from './queue.js';
import { FieldValue } from 'firebase-admin/firestore';

// Illustrations come from Cloudflare's free FLUX model. Each is kept once and shared by everyone who gets this deck.
const FLUX = '@cf/black-forest-labs/flux-1-schnell';
const MAX_IMAGE_B64 = 950_000; // one Firestore document holds at most 1 MiB
const MOCK_IMAGE = `data:image/svg+xml;base64,${Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="800" height="600"><rect width="800" height="600" fill="#f8e8f0"/><g fill="#c98bb9" stroke="#7a4a8f" stroke-width="4">' + Array.from({ length: 24 }, (_, i) => `<ellipse cx="${60 + (i % 6) * 135}" cy="${90 + Math.floor(i / 6) * 140}" rx="58" ry="62"/>`).join('') + '</g></svg>').toString('base64')}`;
async function makeImage(prompt_) {
  if (mock()) return MOCK_IMAGE;
  for (let key = 0; key < keyCount('cloudflare'); key += 1) {
    const r = await fetch(
      `https://api.cloudflare.com/client/v4/accounts/${list('CLOUDFLARE_ACCOUNT_ID')[key]}/ai/run/${FLUX}`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${list('CLOUDFLARE_API_TOKEN')[key]}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ prompt: prompt_.slice(0, 2000), steps: 4 }),
      },
    ).catch(() => null);
    if (!r?.ok) continue;
    const result = await r.json().catch(() => ({}));
    const image = result.result?.image || result.image;
    if (image) return `data:image/jpeg;base64,${image}`;
  }
  return null;
}
// A missing picture never fails a deck: that slide just draws its visual as boxes.
async function addImages(db, job, deck, data, lang) {
  const want = IMAGES[readOptions(data.options).images];
  if (!want || !providerReady('cloudflare')) return;
  const chosen = deck.slides.filter((s) => s.illustration).slice(0, want);
  for (const [i, slide] of chosen.entries()) {
    const src = await makeImage(slide.illustration);
    if (!src || src.length > MAX_IMAGE_B64) continue;
    const id = `${data.hash.slice(0, 16)}-${optionsKey(readOptions(data.options)).slice(0, 6)}-${lang}-${i}`;
    await db.collection('slideImages').doc(id).set({ src });
    slide.imageId = id;
    await job.ref.update({ updatedAt: FieldValue.serverTimestamp() });
  }
}

// ---------- Whole slides in the look of the NotebookLM decks ----------
// No reference pictures are sent: a lite model copied their tissue labels into a chemistry lecture (2026-11-07).
// A text model paints a wordless scene as SVG and names its parts, and slides-art.js places every word by fixed geometry.
// Google's image models answer "limit: 0" on the free tier (checked 2026-11-07), so this is what stays free.
// Every slide is drawn twice: a draft, then a repaint from it, which helps more than a stronger model does.
// Limits read from Google's replies on 2026-11-07: 3-flash-preview and 3.6-flash allow 20 requests a day per model and
// project, so they come last; the lite models took a full day of testing without refusing.
const ART_MODELS = {
  drawn: [
    'gemini-3.5-flash-lite',
    'gemini-flash-lite-latest',
    'gemini-3.1-flash-lite',
    'gemini-3-flash-preview',
  ],
  best: ['gemini-3.6-flash', 'gemini-3-flash-preview', 'gemini-3.5-flash-lite', 'gemini-flash-lite-latest'],
};
const ART_AT_ONCE = 3;
const MAX_ART_SLIDES = 45;
const MAX_ART_CHARS = 900_000;
// Model output is untrusted. Browsers run nothing in an SVG shown as an image, and this strips the risky parts anyway.
export function cleanSvg(raw) {
  const text = String(raw);
  const from = text.indexOf('<svg'),
    to = text.lastIndexOf('</svg>');
  if (from < 0 || to <= from) return null;
  const svg = text
    .slice(from, to + 6)
    .replace(/<(script|foreignObject|iframe|object|embed|image|audio|video|animate\w*|set)\b[^>]*\/>/gi, '')
    .replace(
      /<(script|foreignObject|iframe|object|embed|image|audio|video|animate\w*|set)\b[^>]*>[\s\S]*?<\/\1\s*>/gi,
      '',
    )
    .replace(/\son\w+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, '')
    .replace(/\s(xlink:)?href\s*=\s*("(?!#)[^"]*"|'(?!#)[^']*')/gi, '')
    .replace(/url\(\s*['"]?(?!#)[^)]*\)/gi, 'none')
    .replace(/@import[^;]*;?/gi, '');
  if (svg.length > MAX_ART_CHARS || !/viewBox/i.test(svg.slice(0, 400))) return null;
  return svg;
}
// A daily limit comes back with how long to wait, so that model is left alone until then instead of being asked again.
async function artCall(db, model, route, key, parts, maxOutputTokens) {
  const r = await fetch(`${GEMINI}/v1beta/models/${model}:generateContent`, {
    method: 'POST',
    headers: { ...geminiKey(key), 'Content-Type': 'application/json' },
    signal: AbortSignal.timeout(170_000),
    body: JSON.stringify({ contents: [{ parts }], generationConfig: { temperature: 0.4, maxOutputTokens } }),
  });
  if (r.status === 429) {
    const body = await r.json().catch(() => ({}));
    const wait = (body.error?.details || []).map((d) => parseInt(d.retryDelay, 10)).find((n) => n > 0);
    if (wait) resting.set(routeKey(route, key), Date.now() + wait * 1000);
  }
  if (!r.ok) throw modelError(r.status);
  const result = await r.json();
  await countUsage(db, 'gemini', key);
  return (result.candidates?.[0]?.content?.parts || []).map((p) => p.text || '').join('');
}
async function drawOneSlide(db, slide, deck, index, total, options, key) {
  if (slide.visual?.type === 'table') return cleanSvg(composeTable(slide, deck.language));
  const { custom, drawing } = readOptions(options);
  for (const model of ART_MODELS[drawing] || ART_MODELS.drawn) {
    const route = { p: 'gemini', m: `art:${model}` };
    if ((resting.get(routeKey(route, key)) || 0) > Date.now()) continue;
    try {
      const draft = await artCall(
        db,
        model,
        route,
        key,
        [{ text: scenePrompt(slide, deck.language, custom) }],
        32000,
      );
      const plan = parseScenes(draft);
      if (!plan) continue;
      // A repaint that fails or loses panels leaves the draft standing.
      const repaint = await artCall(db, model, route, key, [{ text: refinePrompt(draft) }], 48000).catch(
        (error) => {
          console.error(`[slides art] repaint ${model}: ${error.message}`);
          return '';
        },
      );
      const finished = parseScenes(repaint);
      return cleanSvg(
        composeSlide(slide, deck.language, finished?.panels.length === plan.panels.length ? finished : plan),
      );
    } catch (error) {
      console.error(`[slides art] ${model}: ${error.message}`);
      const routeRest = resting.get(routeKey(route, key)) || 0;
      if (error.code === 'busy' && routeRest < Date.now())
        resting.set(routeKey(route, key), Date.now() + 60_000);
    }
  }
  return null;
}
// Saves slide by slide, so a restart picks up where it stopped. A slide that could not be drawn keeps its plain diagram,
// and the job never fails because of this. Slides missed on the first pass get one more try, since "busy" passes quickly.
async function drawDeck(db, job, decks, lang, data) {
  const options = readOptions(data.options);
  if (options.drawing === 'fast' || !providerReady('gemini') || !list('GEMINI_API_KEY').length) return;
  const deck = decks[lang];
  const stem = `${data.hash.slice(0, 16)}-${optionsKey(options).slice(0, 6)}-${lang}`;
  const count = Math.min(deck.slides.length, MAX_ART_SLIDES);
  const pass = async () => {
    let next = 0;
    let missesInARow = 0;
    const worker = async () => {
      while (next < count && missesInARow < 3 * ART_AT_ONCE) {
        // past that the quota is gone for now
        const i = next;
        next += 1;
        const slide = deck.slides[i];
        if (slide.artId) continue;
        const svg = await drawOneSlide(db, slide, deck, i, count, data.options, i % keyCount('gemini'));
        if (svg) {
          missesInARow = 0;
          const id = `${stem}-${i}`;
          await db.collection('slideArt').doc(id).set({ svg });
          slide.artId = id;
        } else missesInARow += 1;
        const done = deck.slides.slice(0, count).filter((s) => s.artId).length;
        await job.ref.update({
          decks,
          progress: { lang, done, total: count },
          updatedAt: FieldValue.serverTimestamp(),
        });
      }
    };
    await Promise.all(Array.from({ length: ART_AT_ONCE }, worker));
  };
  await pass();
  if (deck.slides.slice(0, count).some((s) => !s.artId)) await pass();
  await db
    .collection('slideCache')
    .doc(`${data.hash}_${lang}_${data.family}_${optionsKey(options)}`)
    .set({ deck, at: FieldValue.serverTimestamp() });
}

export { addImages, drawDeck };
