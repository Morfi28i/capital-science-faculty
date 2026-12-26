import {
  FAMILIES,
  MAX_ATTEMPTS,
  PROVIDERS,
  STALE_MS,
  countUsage,
  familyReady,
  httpError,
  keyCount,
  millis,
  mock,
  providerReady,
  slidesConfig,
  slidesConfigured,
  usage,
} from './core.js';
import { addImages, drawDeck } from './images.js';
import { callRoute, deleteGeminiFile, waitForFile } from './models.js';
import { notifyStudent } from './notify.js';
import { autoMax, optionsKey, parseDeck, readOptions } from './prompt.js';
import { FieldValue } from 'firebase-admin/firestore';

// A provider that said "no" rests for a while, so the next jobs go straight to one that can answer.
const resting = new Map();
const routeKey = (r, key) => `${r.p}|${r.m}|${key}`;
function candidates(data, config) {
  const wanted =
    data.family && data.family !== 'auto' ? FAMILIES.filter((f) => f.id === data.family) : FAMILIES;
  const out = [];
  for (const family of wanted) {
    if (!familyReady(family, config)) continue;
    for (const route of family.routes) {
      if (!providerReady(route.p)) continue;
      // A scanned PDF can only go to a model that reads files, and text must fit the route's free quota.
      if (data.fileUri ? route.p !== 'gemini' : (data.textChars || (data.text || '').length) > route.maxChars)
        continue;
      out.push({ ...route, family });
    }
  }
  return out;
}
async function generateDeck(db, data, lang, config) {
  const routes = candidates(data, config);
  if (!routes.length) throw httpError(422, 'no route', 'toolong');
  let lastBusy = false;
  for (const route of routes) {
    // A scanned PDF was uploaded with one key, and only that key can read it.
    const keys = data.fileUri
      ? [Number(data.fileKey || 0)]
      : Array.from({ length: keyCount(route.p) }, (_, i) => i);
    for (const key of keys) {
      if ((resting.get(routeKey(route, key)) || 0) > Date.now()) {
        lastBusy = true;
        continue;
      }
      const used = await usage(db);
      if (Number(used.count || 0) >= config.globalDaily) throw httpError(429, 'daily', 'daily');
      const limit = PROVIDERS[route.p].daily;
      if (limit && Number(used[`k_${route.p}_${key}`] || 0) >= limit) {
        lastBusy = true;
        continue;
      }
      try {
        await countUsage(db, route.p, key);
        const deck = parseDeck(await callRoute(route, data, lang, route.maxTokens || 16000, key));
        return { ...deck, madeWith: route.family.label, via: PROVIDERS[route.p].label };
      } catch (error) {
        console.error(`[slides] ${route.p} ${route.m} key ${key + 1}: ${error.message}`);
        if (error.code === 'busy') lastBusy = true;
        resting.set(
          routeKey(route, key),
          Date.now() + (PROVIDERS[route.p].restMinutes || (error.code === 'busy' ? 10 : 30)) * 60_000,
        );
      }
    }
  }
  if (!lastBusy) throw httpError(502, 'no model answered', 'gemini');
  // The job comes back when the first resting model is free again.
  const soonest = Math.min(
    ...routes.flatMap((r) =>
      Array.from({ length: keyCount(r.p) }, (_, k) => resting.get(routeKey(r, k)) || Infinity),
    ),
  );
  throw Object.assign(httpError(429, 'all busy', 'busy'), {
    retryMs: Number.isFinite(soonest) ? Math.max(soonest - Date.now(), 30_000) : 5 * 60_000,
  });
}
// ---------- The worker: one job at a time, resumes whatever a restart left behind ----------
let working = false;
export async function runSlideQueue(db) {
  if (working || !slidesConfigured()) return;
  working = true;
  try {
    for (;;) {
      const config = await slidesConfig(db);
      if (config.paused) return;
      const snap = await db
        .collection('slideJobs')
        .where('status', 'in', ['queued', 'working'])
        .limit(30)
        .get();
      const now = Date.now();
      const next = snap.docs
        .filter((d) =>
          d.get('status') === 'queued'
            ? millis(d.get('notBefore')) <= now
            : now - millis(d.get('updatedAt')) > STALE_MS,
        )
        .sort((a, b) => millis(a.get('createdAt')) - millis(b.get('createdAt')))[0];
      if (!next) return;
      await runJob(db, next, config);
    }
  } finally {
    working = false;
  }
}
const dropSource = () => ({
  text: FieldValue.delete(),
  textParts: FieldValue.delete(),
  textChars: FieldValue.delete(),
  fileUri: FieldValue.delete(),
  fileName: FieldValue.delete(),
  fileMime: FieldValue.delete(),
  fileKey: FieldValue.delete(),
  updatedAt: FieldValue.serverTimestamp(),
});
async function dropParts(job) {
  const parts = await job.ref.collection('parts').get();
  await Promise.all(parts.docs.map((d) => d.ref.delete()));
}
// Only a number the student picked in Advanced can go past the automatic limit.
function capSlides(deck, options) {
  const o = readOptions(options);
  const most = autoMax(o);
  if (o.slides || deck.slides.length <= most) return deck;
  // The closing key-points slide stays.
  return { ...deck, slides: [...deck.slides.slice(0, most - 1), deck.slides[deck.slides.length - 1]] };
}
async function finishFailed(job, code, fileName, fileKey) {
  await deleteGeminiFile(fileName, fileKey);
  await dropParts(job);
  await job.ref.update({ status: 'failed', error: code, ...dropSource() });
  await notifyStudent(job.ref.firestore, job.data(), job.get('name'), true);
}
async function runJob(db, snap, config) {
  const job = snap;
  const data = snap.data();
  const attempts = Number(data.attempts || 0) + 1;
  if (attempts > MAX_ATTEMPTS) return finishFailed(job, 'gemini', data.fileName, data.fileKey);
  await job.ref.update({
    status: 'working',
    attempts,
    waiting: null,
    updatedAt: FieldValue.serverTimestamp(),
  });
  const decks = { ...(data.decks || {}) };
  try {
    if (data.fileName && !mock()) await waitForFile(data.fileName, data.fileKey);
    if (data.textParts) {
      const parts = await job.ref.collection('parts').orderBy('__name__').get();
      data.text = parts.docs.map((d) => d.get('part')).join('');
    }
    for (const lang of data.langs) {
      if (decks[lang]) continue;
      // An Arabic file already gives an Arabic deck, so the second one is not made.
      if (lang === 'ar' && decks.source?.language === 'ar') continue;
      // The second language follows the first deck, or a lite model may give half as many slides.
      const first = Object.values(decks)[0];
      data.outline = first?.slides?.map((s) => s.title).filter(Boolean);
      const deck = capSlides(await generateDeck(db, data, lang, config), data.options);
      if (!deck.isStudyMaterial || !deck.slides.length)
        return await finishFailed(job, 'notlecture', data.fileName, data.fileKey);
      await addImages(db, job, deck, data, lang);
      decks[lang] = deck;
      await job.ref.update({ decks, progress: FieldValue.delete(), updatedAt: FieldValue.serverTimestamp() });
      await db
        .collection('slideCache')
        .doc(`${data.hash}_${lang}_${data.family}_${optionsKey(readOptions(data.options))}`)
        .set({ deck, at: FieldValue.serverTimestamp() });
    }
    for (const lang of Object.keys(decks)) await drawDeck(db, job, decks, lang, data);
    await deleteGeminiFile(data.fileName, data.fileKey);
    await dropParts(job);
    await job.ref.update({ status: 'done', ...dropSource() });
    await notifyStudent(db, data, decks.source?.title || decks[data.langs[0]]?.title || data.name, false);
  } catch (error) {
    const waitMs =
      error.code === 'daily' ? 15 * 60_000 : error.code === 'busy' ? error.retryMs || 5 * 60_000 : 0;
    if (waitMs) {
      // Quota is not the job's fault: it waits without using up an attempt.
      await job.ref.update({
        status: 'queued',
        attempts: attempts - 1,
        waiting: error.code,
        notBefore: new Date(Date.now() + waitMs),
        updatedAt: FieldValue.serverTimestamp(),
      });
      return;
    }
    if (['unreadable', 'toolong'].includes(error.code))
      return finishFailed(job, error.code, data.fileName, data.fileKey);
    console.error('[slides]', error.message);
    await job.ref.update({ status: 'queued', updatedAt: FieldValue.serverTimestamp() });
  }
}
// The free host sleeps, so nothing runs on a timer: any visitor to the site wakes the queue, at most every 5 minutes.
let lastKick = 0;
export function kickSlideQueue(db) {
  if (Date.now() - lastKick < 5 * 60_000) return;
  lastKick = Date.now();
  runSlideQueue(db).catch((e) => console.error('[slides]', e.message));
}

export { candidates, resting, routeKey, working };
