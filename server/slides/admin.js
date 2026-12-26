import {
  FAMILIES,
  PROVIDERS,
  familyReady,
  keyCount,
  mock,
  providerReady,
  slidesConfig,
  slidesConfigured,
  usage,
} from './core.js';
import { callRoute } from './models.js';
import { clean } from './prompt.js';
import { resting, routeKey } from './queue.js';
import { jobView } from './student.js';

// The home page names only models that can really answer, read through a short cache since every visitor asks.
let publicModels = { at: 0, labels: [] };
export async function slidesPublicModels(db) {
  if (Date.now() - publicModels.at < 5 * 60_000) return publicModels.labels;
  const config = await slidesConfig(db);
  const labels = config.paused ? [] : FAMILIES.filter((f) => familyReady(f, config)).map((f) => f.label);
  publicModels = { at: Date.now(), labels };
  return labels;
}

// ---------- Admin ----------
export async function slidesAdminStatus(db) {
  const [config, used, recent] = await Promise.all([
    slidesConfig(db),
    usage(db),
    db.collection('slideJobs').orderBy('createdAt', 'desc').limit(30).get(),
  ]);
  return {
    config,
    configured: slidesConfigured(),
    mock: mock(),
    usedToday: Number(used.count || 0),
    providers: Object.entries(PROVIDERS).map(([id, p]) => ({
      id,
      label: p.label,
      ready: providerReady(id),
      keys: keyCount(id),
      env: p.env,
      used: Number(used[`p_${id}`] || 0),
      daily: p.daily ? p.daily * Math.max(keyCount(id), 1) : null,
    })),
    families: FAMILIES.map((f) => ({
      id: f.id,
      label: f.label,
      enabled: !config.disabled.includes(f.id),
      routes: f.routes.map((r) => ({
        provider: PROVIDERS[r.p].label,
        model: r.m,
        ready: providerReady(r.p),
      })),
    })),
    jobs: recent.docs.map((d) => jobView(d.id, d.data())),
  };
}
export async function saveSlidesConfig(db, d) {
  const next = {};
  if (typeof d.paused === 'boolean') next.paused = d.paused;
  if (Number.isInteger(d.perStudentDaily) && d.perStudentDaily >= 0 && d.perStudentDaily <= 50)
    next.perStudentDaily = d.perStudentDaily;
  if (Number.isInteger(d.globalDaily) && d.globalDaily >= 0 && d.globalDaily <= 100000)
    next.globalDaily = d.globalDaily;
  if (Array.isArray(d.disabled)) next.disabled = d.disabled.filter((id) => FAMILIES.some((f) => f.id === id));
  if (typeof d.message === 'string') next.message = clean(d.message, 240);
  await db.collection('slideState').doc('config').set(next, { merge: true });
  return slidesConfig(db);
}
// Free model lists change often, so the admin can ask every route for a tiny answer and see which still work.
export async function checkSlideRoutes() {
  const out = [];
  for (const family of FAMILIES)
    for (const route of family.routes) {
      const row = { family: family.label, provider: PROVIDERS[route.p].label, model: route.m };
      if (!providerReady(route.p)) {
        out.push({ ...row, result: 'nokey' });
        continue;
      }
      for (let key = 0; key < keyCount(route.p); key += 1) {
        const named = { ...row, key: key + 1 };
        try {
          await callRoute(route, { text: 'Say hello.' }, 'source', 60, key);
          resting.delete(routeKey(route, key));
          out.push({ ...named, result: 'ok' });
        } catch (error) {
          out.push({ ...named, result: error.code === 'badjson' ? 'ok' : error.code || 'error' });
        }
      }
    }
  return out;
}
