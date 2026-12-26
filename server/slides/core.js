// «لخصها تجيب عرقها»: a student sends a lecture, a free AI model writes the slides, the student's browser draws them.
// Only free API tiers are used, and billing must never be added to any of these accounts. The same model is offered
// through several providers, so when one provider's free quota runs out the job moves on to the next one.
// The browser reads the PDF's text and sends only that. A scanned PDF has no text, so it goes to Gemini's Files API,
// which reads pages as images, and is deleted as soon as the job ends. Nothing is kept on Drive.
// Jobs live in Firestore so a restart or the free host going to sleep never loses one.
import net from 'node:net';
import { FieldValue } from 'firebase-admin/firestore';

export const CONSENT_VERSION = 1;
export const MAX_PDF_BYTES = 50 * 1024 * 1024; // Gemini's PDF limit
// Audio, video and images are streamed through to Gemini without being held in memory, so they can be much bigger.
export const MAX_MEDIA_BYTES = 500 * 1024 * 1024;
// Files that only Gemini can read, because they have no text the browser could pull out.
const UPLOAD_TYPES = new Set([
  'application/pdf',
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/heic',
  'image/heif',
  'audio/mpeg',
  'audio/mp3',
  'audio/wav',
  'audio/x-wav',
  'audio/aac',
  'audio/ogg',
  'audio/flac',
  'audio/mp4',
  'audio/x-m4a',
  'video/mp4',
  'video/webm',
  'video/quicktime',
  'video/mpeg',
  'video/x-msvideo',
]);
const MAX_TEXT_BYTES = 3_500_000; // what the Vercel proxy can carry
const TEXT_PART_BYTES = 700_000; // long text waits in pieces, since one Firestore document holds at most 1 MiB
const MIN_TEXT_CHARS = 300;
// Node gives each address 250 ms by default, which fails every model call on a slow connection.
net.setDefaultAutoSelectFamilyAttemptTimeout(10_000);
const GEMINI = 'https://generativelanguage.googleapis.com';
const DEFAULTS = { paused: false, perStudentDaily: 3, globalDaily: 500, disabled: [], message: '' };
const STALE_MS = 6 * 60_000;
const MAX_ATTEMPTS = 3;

// Each key setting may hold several comma-separated keys. Morfi asked for this on 2026-11-06 to raise the capacity; the
// risk that a provider treats several accounts as dodging its limit was explained to Morfi, who chose it.
const list = (name) =>
  String(process.env[name] || '')
    .split(',')
    .map((v) => v.trim())
    .filter(Boolean);
const openAi = (label, name, url, extra = {}) => ({
  label,
  env: [name],
  url: () => url,
  token: (i) => list(name)[i],
  ...extra,
});
// `daily` is the provider's free request limit per account, where its docs state one.
const PROVIDERS = {
  gemini: { label: 'Google AI Studio', env: ['GEMINI_API_KEY'] },
  groq: openAi('Groq', 'GROQ_API_KEY', 'https://api.groq.com/openai/v1/chat/completions', { json: true }),
  openrouter: openAi('OpenRouter', 'OPENROUTER_API_KEY', 'https://openrouter.ai/api/v1/chat/completions', {
    json: true,
    daily: 50,
  }),
  cloudflare: {
    label: 'Cloudflare',
    env: ['CLOUDFLARE_ACCOUNT_ID', 'CLOUDFLARE_API_TOKEN'],
    url: (i) =>
      `https://api.cloudflare.com/client/v4/accounts/${list('CLOUDFLARE_ACCOUNT_ID')[i]}/ai/v1/chat/completions`,
    token: (i) => list('CLOUDFLARE_API_TOKEN')[i],
  },
  mistral: openAi('Mistral', 'MISTRAL_API_KEY', 'https://api.mistral.ai/v1/chat/completions', { json: true }),
  github: openAi(
    'GitHub Models',
    'GITHUB_MODELS_TOKEN',
    'https://models.github.ai/inference/chat/completions',
    { daily: 150 },
  ),
  // Needs no key and no account, so the service still answers before any key is set. It is slow and tried last.
  pollinations: {
    label: 'Pollinations',
    env: [],
    url: () => 'https://text.pollinations.ai/openai',
    token: () => null,
    bare: true,
    restMinutes: 1,
  },
};
// The order here is the order "Auto" tries them in. maxChars keeps a request inside the provider's free per-minute
// tokens (Groq allows about 8,000 a minute, output included).
const FAMILIES = [
  {
    id: 'gemini',
    label: 'Gemini',
    pdf: true,
    routes: [
      // Tested 2026-11-07: the lite model answers in seconds; the bigger ones were overloaded or stayed silent for minutes.
      { p: 'gemini', m: 'gemini-flash-lite-latest', maxChars: 3_500_000 },
      { p: 'gemini', m: 'gemini-3.5-flash-lite', maxChars: 3_500_000 },
      { p: 'gemini', m: 'gemini-3.8-flash', maxChars: 3_500_000 },
    ],
  },
  {
    id: 'kimi',
    label: 'Kimi',
    routes: [{ p: 'cloudflare', m: '@cf/moonshotai/kimi-k2.5', maxChars: 200_000 }],
  },
  {
    id: 'qwen',
    label: 'Qwen',
    routes: [
      { p: 'cloudflare', m: '@cf/qwen/qwen3.8-27b', maxChars: 100_000 },
      { p: 'groq', m: 'qwen/qwen3.8-27b', maxChars: 12_000, maxTokens: 3500 },
    ],
  },
  {
    id: 'gemma',
    label: 'Gemma',
    routes: [
      { p: 'openrouter', m: 'google/gemma-4-31b-it:free', maxChars: 300_000 },
      { p: 'openrouter', m: 'google/gemma-4-26b-a4b-it:free', maxChars: 300_000 },
      { p: 'cloudflare', m: '@cf/google/gemma-4-26b-a4b-it', maxChars: 100_000 },
    ],
  },
  {
    id: 'glm',
    label: 'GLM',
    routes: [{ p: 'cloudflare', m: '@cf/zai-org/glm-4.7-flash', maxChars: 100_000 }],
  },
  {
    id: 'gptoss',
    label: 'GPT-OSS',
    routes: [
      { p: 'cloudflare', m: '@cf/openai/gpt-oss-120b', maxChars: 100_000 },
      { p: 'groq', m: 'openai/gpt-oss-120b', maxChars: 12_000, maxTokens: 3500 },
    ],
  },
  {
    id: 'nemotron',
    label: 'Nemotron',
    routes: [
      { p: 'openrouter', m: 'nvidia/nemotron-3.5-lightning:free', maxChars: 300_000 },
      { p: 'openrouter', m: 'nvidia/nemotron-3.5-super-vl:free', maxChars: 300_000 },
      { p: 'openrouter', m: 'nvidia/nemotron-3-ultra-550b-a55b:free', maxChars: 300_000 },
    ],
  },
  {
    id: 'deepseek',
    label: 'DeepSeek',
    routes: [{ p: 'github', m: 'deepseek/deepseek-r1', maxChars: 12_000, maxTokens: 3000 }],
  },
  {
    id: 'mistral',
    label: 'Mistral',
    routes: [
      { p: 'mistral', m: 'mistral-small-latest', maxChars: 60_000 },
      { p: 'mistral', m: 'mistral-large-latest', maxChars: 60_000 },
    ],
  },
  {
    id: 'llama',
    label: 'Llama',
    routes: [{ p: 'cloudflare', m: '@cf/meta/llama-4-scout-17b-16e-instruct', maxChars: 100_000 }],
  },
  {
    id: 'dots',
    label: 'Dots',
    routes: [{ p: 'openrouter', m: 'dots-studio/dots-3-note-preview:free', maxChars: 300_000 }],
  },
  {
    id: 'flint',
    label: 'Flint',
    routes: [{ p: 'openrouter', m: 'recursive/flint-v1.0:free', maxChars: 300_000 }],
  },
  {
    id: 'xing',
    label: 'Xing',
    routes: [{ p: 'openrouter', m: 'xingchen-agi/xing4.0-29b-a4b:free', maxChars: 300_000 }],
  },
  {
    id: 'north',
    label: 'North',
    routes: [{ p: 'openrouter', m: 'cohere/north-mini-code:free', maxChars: 300_000 }],
  },
  {
    id: 'openfree',
    label: 'OpenRouter Free',
    routes: [{ p: 'openrouter', m: 'openrouter/free', maxChars: 100_000 }],
  },
  {
    id: 'pollinations',
    label: 'GPT-OSS Mini',
    routes: [{ p: 'pollinations', m: 'openai-fast', maxChars: 60_000 }],
  },
];

const httpError = (status, message, code) => Object.assign(new Error(message), { status, code });
const mock = () => process.env.SLIDES_MOCK === '1';
const providerReady = (id) => mock() || PROVIDERS[id].env.every((name) => list(name).length);
// How many usable keys a provider has. A pair like Cloudflare's counts only complete pairs.
const keyCount = (id) => {
  const counts = PROVIDERS[id].env.map((name) => list(name).length);
  if (!counts.length) return 1;
  return Math.min(...counts) || (mock() ? 1 : 0);
};
const familyReady = (f, config) =>
  !config.disabled.includes(f.id) && f.routes.some((r) => providerReady(r.p));
export const slidesConfigured = () => Object.keys(PROVIDERS).some(providerReady);
// Gemini's daily quota resets at midnight Pacific time, so the counters follow the same day.
const today = () => new Date().toLocaleDateString('en-CA', { timeZone: 'America/Los_Angeles' });
const millis = (value) => value?.toMillis?.() || 0;

export async function slidesConfig(db) {
  const doc = await db.collection('slideState').doc('config').get();
  return { ...DEFAULTS, ...(doc.exists ? doc.data() : {}) };
}
async function usage(db) {
  const doc = await db.collection('slideState').doc(`usage-${today()}`).get();
  return doc.exists ? doc.data() : {};
}
const countUsage = (db, provider, key = 0) =>
  db
    .collection('slideState')
    .doc(`usage-${today()}`)
    .set(
      {
        count: FieldValue.increment(1),
        [`p_${provider}`]: FieldValue.increment(1),
        [`k_${provider}_${key}`]: FieldValue.increment(1),
        at: FieldValue.serverTimestamp(),
      },
      { merge: true },
    );

export {
  FAMILIES,
  GEMINI,
  MAX_ATTEMPTS,
  MAX_TEXT_BYTES,
  MIN_TEXT_CHARS,
  PROVIDERS,
  STALE_MS,
  TEXT_PART_BYTES,
  UPLOAD_TYPES,
  countUsage,
  familyReady,
  httpError,
  keyCount,
  list,
  millis,
  mock,
  providerReady,
  today,
  usage,
};
