import { readFile, writeFile } from 'node:fs/promises';

import path from 'node:path';
import { root } from './core.js';
import { firebase, firebaseConfigured } from './firebase.js';

const dbPath = path.join(root, 'data/site.json'),
  driveCatalogPath = path.join(root, 'data/drive-catalog.json');
const readLocalDB = async () => JSON.parse(await readFile(dbPath, 'utf8'));
const siteContentRef = () => firebase().db.collection('site').doc('content');
async function readDB() {
  if (!firebaseConfigured()) return readLocalDB();
  const ref = siteContentRef(),
    snapshot = await ref.get();
  if (snapshot.exists) return snapshot.data();
  // Seed Firestore once from the checked-in catalog. Transactions prevent two
  // cold starts from overwriting an edit made during the first request.
  const initial = await readLocalDB();
  return firebase().db.runTransaction(async (tx) => {
    const current = await tx.get(ref);
    if (current.exists) return current.data();
    tx.set(ref, initial);
    return initial;
  });
}
// The first change of each day keeps a copy of the content as it was before it, so a wrong delete can be undone
// from the dashboard. The newest COPIES_KEPT copies stay.
const COPIES_KEPT = 30;
const copiesRef = () => firebase().db.collection('siteHistory');
async function keepCopy(id) {
  const current = await siteContentRef().get();
  if (!current.exists) return;
  try {
    await copiesRef().doc(id).create({ content: current.data(), savedAt: new Date().toISOString() });
  } catch (error) {
    if (error.code === 6) return; // today's copy is already there
    throw error;
  }
  const old = await copiesRef().orderBy('savedAt', 'desc').offset(COPIES_KEPT).limit(20).get();
  await Promise.all(old.docs.map((doc) => doc.ref.delete()));
}
async function listCopies() {
  const snap = await copiesRef().orderBy('savedAt', 'desc').limit(COPIES_KEPT).get();
  return snap.docs.map((doc) => {
    const { content, savedAt } = doc.data();
    return {
      id: doc.id,
      savedAt,
      items: ['subjects', 'lectures', 'advising', 'official'].reduce(
        (n, key) => n + (content[key]?.length || 0),
        0,
      ),
    };
  });
}
async function restoreCopy(id) {
  const copy = await copiesRef().doc(id).get();
  if (!copy.exists) return false;
  // What is being replaced is kept too, so a restore can itself be undone.
  await keepCopy(`before-${new Date().toISOString().replace(/[:.]/g, '-')}`);
  await siteContentRef().set(copy.data().content);
  return true;
}
async function readDriveCatalog(fallback) {
  try {
    return JSON.parse(await readFile(driveCatalogPath, 'utf8'));
  } catch {
    return fallback || [];
  }
}
async function saveDB(d) {
  if (firebaseConfigured()) {
    await keepCopy(new Date().toISOString().slice(0, 10));
    await siteContentRef().set(d);
    return;
  }
  await writeFile(dbPath, JSON.stringify(d, null, 2));
}
const contentFields = [
  'title',
  'titleAr',
  'titleEn',
  'url',
  'category',
  'categoryEn',
  'note',
  'noteEn',
  'kind',
];
// Store only known content fields so a dashboard edit cannot smuggle arbitrary data into the site JSON.
function cleanContentItem(item, existing = {}) {
  const clean = { ...existing };
  for (const key of contentFields) {
    if (!(key in item)) continue;
    const value = String(item[key] ?? '').trim();
    if (value) clean[key] = value.slice(0, key === 'url' ? 2000 : key.startsWith('note') ? 600 : 180);
    else delete clean[key];
  }
  if (!['whatsapp', 'facebook', 'telegram', 'drive', 'link'].includes(clean.kind)) clean.kind = 'link';
  return clean;
}
function safeUrl(u) {
  try {
    const x = new URL(u);
    return ['https:', 'http:'].includes(x.protocol);
  } catch {
    return false;
  }
}

export { cleanContentItem, listCopies, readDB, readDriveCatalog, readLocalDB, restoreCopy, safeUrl, saveDB };
