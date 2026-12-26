import { GEMINI, PROVIDERS, httpError, list, mock } from './core.js';
import { prompt } from './prompt.js';

// ---------- Talking to the models ----------
function modelError(status) {
  const code =
    status === 429 || status === 402 || status === 503
      ? 'busy'
      : status === 401 || status === 403
        ? 'blocked'
        : 'gemini';
  return httpError(502, `model HTTP ${status}`, code);
}
const geminiKey = (i = 0) => ({ 'x-goog-api-key': list('GEMINI_API_KEY')[i] });
async function uploadToGemini(chunks, size, name, key, mime) {
  const start = await fetch(`${GEMINI}/upload/v1beta/files`, {
    method: 'POST',
    headers: {
      ...geminiKey(key),
      'X-Goog-Upload-Protocol': 'resumable',
      'X-Goog-Upload-Command': 'start',
      'X-Goog-Upload-Header-Content-Length': String(size),
      'X-Goog-Upload-Header-Content-Type': mime,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ file: { display_name: name.slice(0, 120) } }),
  });
  const target = start.headers.get('x-goog-upload-url');
  if (!start.ok || !target) throw modelError(start.status);
  const done = await fetch(target, {
    method: 'POST',
    headers: {
      'X-Goog-Upload-Offset': '0',
      'X-Goog-Upload-Command': 'upload, finalize',
      'Content-Length': String(size),
    },
    body: ReadableStream.from(chunks),
    duplex: 'half',
  });
  if (!done.ok) throw modelError(done.status);
  const { file } = await done.json();
  return { uri: file.uri, name: file.name };
}
async function waitForFile(name, key) {
  for (let i = 0; i < 40; i += 1) {
    const r = await fetch(`${GEMINI}/v1beta/${name}`, { headers: geminiKey(key) });
    if (!r.ok) throw modelError(r.status);
    const file = await r.json();
    if (file.state === 'ACTIVE') return;
    if (file.state === 'FAILED') throw httpError(422, 'unreadable', 'unreadable');
    await new Promise((resolve) => setTimeout(resolve, 3000));
  }
  throw httpError(504, 'timeout', 'timeout');
}
const deleteGeminiFile = (name, key) =>
  name && !mock()
    ? fetch(`${GEMINI}/v1beta/${name}`, { method: 'DELETE', headers: geminiKey(key) }).catch(() => {})
    : Promise.resolve();
async function callGemini(route, data, lang, maxTokens, key) {
  const parts = data.fileUri
    ? [
        { fileData: { mimeType: data.fileMime || 'application/pdf', fileUri: data.fileUri } },
        { text: prompt(lang, data.options, data.outline) },
      ]
    : [{ text: prompt(lang, data.options, data.outline) }, { text: `<document>\n${data.text}\n</document>` }];
  const r = await fetch(`${GEMINI}/v1beta/models/${encodeURIComponent(route.m)}:generateContent`, {
    method: 'POST',
    headers: { ...geminiKey(key), 'Content-Type': 'application/json' },
    signal: AbortSignal.timeout(170_000),
    body: JSON.stringify({
      contents: [{ parts }],
      generationConfig: {
        responseMimeType: 'application/json',
        temperature: 0.2,
        ...(maxTokens ? { maxOutputTokens: maxTokens } : {}),
      },
    }),
  });
  if (!r.ok) throw modelError(r.status);
  const result = await r.json();
  return (result.candidates?.[0]?.content?.parts || []).map((p) => p.text || '').join('');
}
async function callOpenAiStyle(route, data, lang, maxTokens, key) {
  const provider = PROVIDERS[route.p];
  const r = await fetch(provider.url(key), {
    method: 'POST',
    headers: {
      ...(provider.token(key) ? { Authorization: `Bearer ${provider.token(key)}` } : {}),
      'Content-Type': 'application/json',
    },
    signal: AbortSignal.timeout(170_000),
    body: JSON.stringify({
      model: route.m,
      ...(provider.bare ? { reasoning_effort: 'low' } : { temperature: 0.2, max_tokens: maxTokens }),
      ...(provider.json ? { response_format: { type: 'json_object' } } : {}),
      messages: [
        { role: 'system', content: prompt(lang, data.options, data.outline) },
        { role: 'user', content: `<document>\n${data.text}\n</document>` },
      ],
    }),
  });
  if (!r.ok) {
    console.error(`[slides] ${route.p} said: ${(await r.text().catch(() => '')).slice(0, 200)}`);
    throw modelError(r.status);
  }
  const result = await r.json();
  return result.choices?.[0]?.message?.content || '';
}
function mockAnswer(route, lang, key) {
  const failing = (process.env.SLIDES_MOCK_FAIL || '').split(',');
  if (failing.includes(route.p) || failing.includes(`${route.p}#${key}`)) throw modelError(429);
  const ar = lang === 'ar';
  const it = (a, e, x = '', y = '') => ({ title: ar ? a : e, text: ar ? x : y });
  return JSON.stringify({
    isStudyMaterial: true,
    title: ar ? 'محاضرة تجريبية: أنواع الأنسجة (Tissues)' : 'Sample lecture: types of tissue',
    language: ar ? 'ar' : 'en',
    slides: [
      {
        title: ar ? 'تصنيف الأنسجة (Tissues)' : 'The taxonomy of tissues',
        bullets: [],
        visual: {
          type: 'tree',
          root: ar ? 'النسيج (Tissue)' : 'Tissue',
          items: [
            it('طلائي (Epithelial)', 'Epithelial', 'يغطي الأسطح', 'Covers surfaces'),
            it('ضام (Connective)', 'Connective', 'يربط ويدعم', 'Binds and supports'),
            it('عضلي (Muscular)', 'Muscular', 'للحركة', 'For movement'),
            it('عصبي (Nervous)', 'Nervous', 'ينقل الإشارات', 'Carries signals'),
          ],
        },
        note: ar ? 'نسخة تجريبية: مفيش موديل حقيقي هنا.' : 'Mock deck: no real model call.',
      },
      {
        title: ar ? 'مراحل تكوين النسيج' : 'How a tissue forms',
        bullets: [],
        visual: {
          type: 'flow',
          items: [
            it('خلية', 'Cell', 'الوحدة الأساسية', 'The basic unit'),
            it('تمايز', 'Differentiation', 'تأخذ وظيفة', 'Takes a role'),
            it('تجمع', 'Grouping', 'خلايا متشابهة', 'Similar cells'),
            it('نسيج', 'Tissue', 'يؤدي وظيفة', 'Does a job'),
          ],
        },
      },
      {
        title: ar ? 'خصائص النسيج الطلائي' : 'Features of epithelium',
        bullets: [],
        illustration: 'A clean textbook illustration of epithelial tissue',
        visual: {
          type: 'labels',
          items: [
            it('التراص', 'Tightly packed', 'خلايا متلاصقة', 'Cells close together'),
            it('الغشاء القاعدي', 'Basement membrane', 'تستقر عليه الخلايا', 'Cells rest on it'),
            it('لا وعائي', 'Avascular', 'بلا أوعية', 'No blood vessels'),
            it('السطح القمي', 'Apical surface', 'سطح حر', 'A free surface'),
          ],
        },
      },
      {
        title: ar ? 'مقارنة' : 'Comparison',
        bullets: [],
        visual: {
          type: 'table',
          headers: ar ? ['النسيج', 'الوظيفة', 'المثال'] : ['Tissue', 'Role', 'Example'],
          rows: ar
            ? [
                ['طلائي', 'تغطية', 'الجلد'],
                ['عضلي', 'حركة', 'القلب'],
                ['عصبي', 'إشارات', 'المخ'],
              ]
            : [
                ['Epithelial', 'Covering', 'Skin'],
                ['Muscular', 'Movement', 'Heart'],
                ['Nervous', 'Signals', 'Brain'],
              ],
        },
      },
      {
        title: ar ? 'أهم النقاط' : 'Key points',
        bullets: ar
          ? [
              'أربع أنواع رئيسية من الأنسجة (Tissues).',
              'كل نوع له تركيب ووظيفة.',
              'الجهد (Voltage) مثال على كمية فيزيائية.',
            ]
          : [
              'There are four main tissue types.',
              'Each has its own structure and role.',
              'Voltage is a physical quantity.',
            ],
        formula: 'V = I R',
        note: ar ? 'راجع الوحدات في الامتحان.' : 'Check the units in the exam.',
      },
    ],
  });
}
const callRoute = (route, data, lang, maxTokens, key = 0) =>
  mock()
    ? Promise.resolve().then(() => mockAnswer(route, lang, key))
    : route.p === 'gemini'
      ? callGemini(route, data, lang, maxTokens, key)
      : callOpenAiStyle(route, data, lang, maxTokens, key);

export { callRoute, deleteGeminiFile, geminiKey, modelError, uploadToGemini, waitForFile };
