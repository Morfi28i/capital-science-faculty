import crypto from 'node:crypto';
import {
  CONSENT_VERSION,
  FAMILIES,
  MAX_MEDIA_BYTES,
  MAX_PDF_BYTES,
  MAX_TEXT_BYTES,
  MIN_TEXT_CHARS,
  TEXT_PART_BYTES,
  UPLOAD_TYPES,
  familyReady,
  httpError,
  keyCount,
  millis,
  mock,
  providerReady,
  slidesConfig,
  slidesConfigured,
  today,
} from './core.js';
import { deleteGeminiFile, uploadToGemini } from './models.js';
import { lookingAt, pushKeys } from './notify.js';
import { LANGS, autoTargetFor, clean, optionsKey, readOptions } from './prompt.js';
import { candidates, runSlideQueue } from './queue.js';
import { FieldValue } from 'firebase-admin/firestore';

// ---------- Student endpoints (the caller is already a verified Firebase user) ----------
const jobView = (id, d, withDecks = false) => ({
  id,
  status: d.status,
  error: d.error || null,
  waiting: d.status === 'queued' ? d.waiting || null : null,
  name: d.name,
  langs: d.langs,
  family: d.family,
  progress: d.status === 'working' ? d.progress || null : null,
  ready: Object.keys(d.decks || {}),
  title: d.decks?.source?.title || d.decks?.ar?.title || '',
  createdAt: millis(d.createdAt),
  ...(withDecks ? { decks: d.decks || {} } : {}),
});
async function studentJobs(db, uid) {
  const snap = await db.collection('slideJobs').where('uid', '==', uid).limit(100).get();
  return snap.docs.sort((a, b) => millis(b.get('createdAt')) - millis(a.get('createdAt')));
}
const pickLangs = (choice) =>
  choice === 'ar' || choice === 'en' || Object.hasOwn(LANGS, choice)
    ? [choice]
    : choice === 'both'
      ? ['source', 'ar']
      : ['source'];
// Everything both kinds of upload must pass before the content is read.
async function gate(db, uid, ref) {
  const snap = await ref.get();
  if (snap.get('slidesConsent.choice') !== 'yes') throw httpError(403, 'consent required', 'consent');
  const config = await slidesConfig(db);
  if (config.paused || !slidesConfigured()) throw httpError(503, 'paused', 'paused');
  const jobs = await studentJobs(db, uid);
  if (jobs.some((d) => ['queued', 'working'].includes(d.get('status'))))
    throw httpError(409, 'one at a time', 'inprogress');
  const dayStart = new Date(`${today()}T00:00:00-08:00`).getTime();
  const used = jobs.filter(
    (d) => millis(d.get('createdAt')) >= dayStart && d.get('status') !== 'failed' && !d.get('fromCache'),
  ).length;
  return { config, used };
}
function pickFamily(value, config) {
  if (!value || value === 'auto') return 'auto';
  const family = FAMILIES.find((f) => f.id === value);
  if (!family || !familyReady(family, config)) throw httpError(400, 'unknown model', 'nomodel');
  return family.id;
}
// The same lecture with the same model was already done: no quota used, and the student has it at once.
async function fromCache(db, base, hash, langs, family) {
  const tail = optionsKey(base.options);
  const cached = await Promise.all(
    langs.map((l) => db.collection('slideCache').doc(`${hash}_${l}_${family}_${tail}`).get()),
  );
  const sourceIsArabic = cached[0]?.get?.('deck.language') === 'ar';
  if (!cached.every((c, i) => c.exists || (langs[i] === 'ar' && sourceIsArabic))) return null;
  const decks = {};
  langs.forEach((l, i) => {
    if (cached[i].exists) decks[l] = cached[i].get('deck');
  });
  const doc = await db.collection('slideJobs').add({ ...base, status: 'done', decks, fromCache: true });
  return doc.id;
}
const jobBase = (uid, name, langs, hash, family, options) => ({
  uid,
  options: readOptions(options),
  name: clean(name, 160) || 'lecture.pdf',
  langs,
  hash,
  family,
  attempts: 0,
  createdAt: FieldValue.serverTimestamp(),
  updatedAt: FieldValue.serverTimestamp(),
});
// Passes the upload along piece by piece, checking the limit and the file's first bytes and hashing as it goes.
async function* inspected(req, mime, limit, hash) {
  let size = 0;
  let checked = mime !== 'application/pdf';
  for await (const chunk of req) {
    size += chunk.length;
    if (size > limit) throw httpError(413, 'too large', 'toolarge');
    if (!checked) {
      if (chunk.subarray(0, 5).toString('latin1') !== '%PDF-') throw httpError(415, 'pdf only', 'notpdf');
      checked = true;
    }
    hash.update(chunk);
    yield chunk;
  }
}
async function createFromFile(req, url, db, uid, ref) {
  const { config, used } = await gate(db, uid, ref);
  const family = pickFamily(url.searchParams.get('family'), config);
  if (family !== 'auto' && !FAMILIES.find((f) => f.id === family).pdf)
    throw httpError(400, 'needs text', 'needtext');
  if (!providerReady('gemini') || !familyReady(FAMILIES[0], config))
    throw httpError(400, 'needs text', 'needtext');
  const mime = String(req.headers['content-type'] || '')
    .split(';')[0]
    .trim()
    .toLowerCase();
  if (!UPLOAD_TYPES.has(mime)) throw httpError(415, 'unsupported', 'notpdf');
  const limit = mime === 'application/pdf' ? MAX_PDF_BYTES : MAX_MEDIA_BYTES;
  const size = Number(req.headers['content-length']);
  if (!Number.isFinite(size) || size <= 0) throw httpError(411, 'length required', 'toolarge');
  if (size > limit) throw httpError(413, 'too large', 'toolarge');
  if (used >= config.perStudentDaily) throw httpError(429, 'student limit', 'studentlimit');
  const langs = pickLangs(url.searchParams.get('lang'));
  let options = {};
  try {
    options = JSON.parse(url.searchParams.get('options') || '{}');
  } catch {}
  const hash = crypto.createHash('sha256');
  const name = url.searchParams.get('name');
  // Spread uploaded files across the keys, so no single key's quota takes them all.
  const fileKey = crypto.randomInt(keyCount('gemini'));
  const stream = inspected(req, mime, limit, hash);
  let file = { uri: 'mock', name: '' };
  if (mock()) for await (const chunk of stream) void chunk;
  else file = await uploadToGemini(stream, size, clean(name, 160) || 'lecture', fileKey, mime);
  const digest = hash.digest('hex');
  const base = jobBase(uid, name, langs, digest, 'gemini', {
    ...options,
    autoTarget: autoTargetFor({ bytes: size, mime }),
  });
  const hit = await fromCache(db, base, digest, langs, 'gemini');
  if (hit) {
    await deleteGeminiFile(file.name, fileKey);
    return hit;
  }
  const doc = await db.collection('slideJobs').add({
    ...base,
    status: 'queued',
    fileUri: file.uri,
    fileName: file.name,
    fileMime: mime,
    fileKey,
    decks: {},
    notBefore: new Date(0),
  });
  return doc.id;
}
async function createFromText(d, db, uid, ref) {
  const { config, used } = await gate(db, uid, ref);
  const family = pickFamily(d.family, config);
  const text = String(d.text || '').trim();
  if (text.length < MIN_TEXT_CHARS) throw httpError(422, 'too little text', 'notext');
  if (Buffer.byteLength(text) > MAX_TEXT_BYTES) throw httpError(413, 'too large', 'toolarge');
  const langs = pickLangs(d.lang);
  const hash = crypto.createHash('sha256').update(text).digest('hex');
  const base = jobBase(uid, d.name, langs, hash, family, {
    ...d.options,
    autoTarget: autoTargetFor({ chars: text.length }),
  });
  const hit = await fromCache(db, base, hash, langs, family);
  if (hit) return hit;
  if (used >= config.perStudentDaily) throw httpError(429, 'student limit', 'studentlimit');
  if (!candidates({ family, text }, config).length) throw httpError(422, 'no route', 'toolong');
  const buffer = Buffer.from(text);
  const fits = buffer.length <= TEXT_PART_BYTES;
  const doc = db.collection('slideJobs').doc();
  if (!fits) {
    // Split by characters, so a letter is never cut in half.
    const parts = text.match(new RegExp(`[\\s\\S]{1,${Math.floor(TEXT_PART_BYTES / 4)}}`, 'g'));
    await Promise.all(
      parts.map((part, i) => doc.collection('parts').doc(String(i).padStart(4, '0')).set({ part })),
    );
  }
  await doc.set({
    ...base,
    status: 'queued',
    ...(fits ? { text } : { textParts: true, textChars: text.length }),
    decks: {},
    notBefore: new Date(0),
  });
  return doc.id;
}
const CODES = {
  consent: 403,
  paused: 503,
  inprogress: 409,
  toolarge: 413,
  notpdf: 415,
  studentlimit: 429,
  busy: 429,
  blocked: 503,
  gemini: 502,
  needtext: 400,
  nomodel: 400,
  notext: 422,
  toolong: 422,
};

// Returns true when it handled the request.
export async function handleStudentSlides(req, res, url, { db, decoded, ref, json, body }) {
  const p = url.pathname.replace('/api/firebase/slides', '');
  const uid = decoded.uid;
  const wake = () => runSlideQueue(db).catch((e) => console.error('[slides]', e.message));
  if (req.method === 'POST' && p === '/consent') {
    const d = await body(req, 2000);
    if (!['yes', 'no'].includes(d.choice)) return (json(res, 400, { error: 'Bad choice.' }), true);
    const slidesConsent = { choice: d.choice, version: CONSENT_VERSION, at: new Date().toISOString() };
    await ref.set({ slidesConsent }, { merge: true });
    return (json(res, 200, { slidesConsent }), true);
  }
  if (req.method === 'POST' && p === '/notify') {
    const d = await body(req, 3000);
    const slidesNotify = { bell: d.bell === true, email: d.email === true, push: d.push === true };
    const update = { slidesNotify, ...(decoded.email ? { slidesEmail: decoded.email } : {}) };
    if (typeof d.endpoint === 'string' && /^https:\/\/[^\s]{10,800}$/.test(d.endpoint)) {
      if (d.push) update.slidesPush = FieldValue.arrayUnion(d.endpoint);
      else update.slidesPush = FieldValue.arrayRemove(d.endpoint);
    }
    await ref.set(update, { merge: true });
    return (json(res, 200, { slidesNotify }), true);
  }
  if (req.method === 'GET' && p === '/status') {
    const config = await slidesConfig(db);
    const snap = await ref.get();
    return (
      json(res, 200, {
        available: slidesConfigured() && !config.paused,
        message: config.message || '',
        consent: snap.get('slidesConsent') || null,
        consentVersion: CONSENT_VERSION,
        notify: snap.get('slidesNotify') || { bell: false, email: false, push: false },
        hasEmail: Boolean(snap.get('email') || decoded.email),
        pushKey: (await pushKeys(db)).publicKey,
        maxBytes: MAX_PDF_BYTES,
        maxMediaBytes: MAX_MEDIA_BYTES,
        perStudentDaily: config.perStudentDaily,
        models: FAMILIES.filter((f) => familyReady(f, config)).map((f) => ({
          id: f.id,
          label: f.label,
          pdf: Boolean(f.pdf),
        })),
      }),
      true
    );
  }
  if (req.method === 'POST' && (p === '/upload' || p === '/text')) {
    try {
      const id =
        p === '/upload'
          ? await createFromFile(req, url, db, uid, ref)
          : await createFromText(await body(req, MAX_TEXT_BYTES * 3), db, uid, ref);
      wake();
      return (json(res, 200, { id }), true);
    } catch (error) {
      if (!error.code) throw error;
      // Refused before the file was read: drain it, or the browser sees a dropped connection instead of the reason.
      req.resume();
      if (['busy', 'blocked', 'gemini'].includes(error.code)) console.error('[slides upload]', error.message);
      return (
        json(res, CODES[error.code] || error.status || 500, { error: error.code, code: error.code }),
        true
      );
    }
  }
  if (url.searchParams.get('here') === '1') lookingAt.set(uid, Date.now());
  if (req.method === 'GET' && p === '/jobs') {
    wake();
    const docs = await studentJobs(db, uid);
    return (
      json(res, 200, {
        jobs: docs
          .filter((d) => !d.get('hidden'))
          .slice(0, 100)
          .map((d) => jobView(d.id, d.data())),
      }),
      true
    );
  }
  const art = p.match(/^\/art\/([\w-]{1,100})$/);
  if (art && req.method === 'GET') {
    const snap = await db.collection('slideArt').doc(art[1]).get();
    if (!snap.exists) return (json(res, 404, { error: 'Not found.' }), true);
    return (json(res, 200, { svg: snap.get('svg') }), true);
  }
  const picture = p.match(/^\/image\/([\w-]{1,80})$/);
  if (picture && req.method === 'GET') {
    const snap = await db.collection('slideImages').doc(picture[1]).get();
    if (!snap.exists) return (json(res, 404, { error: 'Not found.' }), true);
    return (json(res, 200, { src: snap.get('src') }), true);
  }
  const removal = p.match(/^\/jobs\/([\w-]{1,40})\/remove$/);
  if (removal && req.method === 'POST') {
    const job = db.collection('slideJobs').doc(removal[1]);
    const snap = await job.get();
    if (!snap.exists || snap.get('uid') !== uid) return (json(res, 404, { error: 'Not found.' }), true);
    await job.update({ hidden: true, decks: {}, updatedAt: FieldValue.serverTimestamp() });
    return (json(res, 200, { ok: true }), true);
  }
  const match = p.match(/^\/jobs\/([\w-]{1,40})$/);
  if (match && req.method === 'GET') {
    wake();
    const snap = await db.collection('slideJobs').doc(match[1]).get();
    if (!snap.exists || snap.get('uid') !== uid) return (json(res, 404, { error: 'Not found.' }), true);
    return (json(res, 200, { job: jobView(snap.id, snap.data(), true) }), true);
  }
  return false;
}

export { jobView };
