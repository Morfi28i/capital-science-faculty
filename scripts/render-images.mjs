// Draws the pictures that ship with the site: the slide samples on the home page and the card shown when a link
// is shared. Run it only after changing the slide themes or the samples below:
//   PLAYWRIGHT=/path/to/playwright-core CHROMIUM=/path/to/chromium node scripts/render-images.mjs http://localhost:3001
import { mkdir, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';

const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT || 'playwright-core');
const origin = process.argv[2] || 'http://localhost:3000';
function samplesIn(lang) {
  const L = (ar, en) => (lang === 'ar' ? ar : en);
  const c = (a, e, x, y) => ({ title: L(a, e), text: L(x, y) });
  return [
    [
      'study',
      {
        title: L('تصنيف الأنسجة الأربعة (Tissues)', 'The four foundational tissues'),
        bullets: [],
        visual: {
          type: 'tree',
          root: L('النسيج (Tissue)', 'Tissue'),
          items: [
            c('طلائي', 'Epithelial', 'يغطي الأسطح', 'Covers surfaces'),
            c('ضام', 'Connective', 'يربط ويدعم', 'Binds and supports'),
            c('عضلي', 'Muscular', 'للحركة', 'For movement'),
            c('عصبي', 'Nervous', 'للإشارات', 'For signals'),
          ],
        },
      },
    ],
    [
      'board',
      {
        title: L('خطوات حل المعادلة', 'Solving an equation'),
        bullets: [],
        formula: 'ax² + bx + c = 0',
        visual: {
          type: 'flow',
          items: [
            c('جمّع الحدود', 'Collect terms', 'في طرف واحد', 'On one side'),
            c('احسب المميز', 'Find the discriminant', 'b² − 4ac', 'b² − 4ac'),
            c('طبّق القانون', 'Apply the formula', 'الجذور', 'The roots'),
          ],
        },
      },
    ],
    [
      'blueprint',
      {
        title: L('مقارنة الروابط الكيميائية', 'Comparing chemical bonds'),
        bullets: [],
        visual: {
          type: 'table',
          headers: L('الرابطة,التكوين,مثال', 'Bond,Forms by,Example').split(','),
          rows: [
            { cells: L('أيونية,نقل إلكترونات,NaCl', 'Ionic,Electron transfer,NaCl').split(',') },
            { cells: L('تساهمية,مشاركة إلكترونات,H₂O', 'Covalent,Electron sharing,H₂O').split(',') },
            { cells: L('فلزية,بحر إلكترونات,Cu', 'Metallic,Electron sea,Cu').split(',') },
          ],
        },
      },
    ],
    [
      'lab',
      {
        title: L('قوانين نيوتن (Newton)', 'Newton’s laws'),
        bullets: [],
        note: L('بييجي كتير في الامتحان', 'Often on the exam'),
        visual: {
          type: 'cards',
          items: [
            c('الأول', 'First', 'القصور الذاتي', 'Inertia'),
            c('التاني', 'Second', 'F = m a', 'F = m a'),
            c('التالت', 'Third', 'الفعل ورد الفعل', 'Action and reaction'),
          ],
        },
      },
    ],
    [
      'sunset',
      {
        title: L('أهم النقاط', 'Key points'),
        bullets: [
          L('السرعة (Velocity) ليها اتجاه.', 'Velocity has a direction.'),
          L('العجلة بتغيّر السرعة.', 'Acceleration changes velocity.'),
          L('القوة بتسبب العجلة.', 'Force causes acceleration.'),
        ],
        formula: 'v = u + a t',
      },
    ],
    [
      'ink',
      {
        title: L('الخلية النباتية والحيوانية', 'Plant and animal cells'),
        bullets: [],
        visual: {
          type: 'compare',
          items: [
            c('النباتية', 'Plant cell', 'جدار خلوي وبلاستيدات', 'Cell wall and chloroplasts'),
            c('الحيوانية', 'Animal cell', 'من غير جدار خلوي', 'No cell wall'),
          ],
        },
      },
    ],
  ];
}
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM }),
  page = await browser.newPage({ viewport: { width: 1200, height: 630 } });
await page.goto(origin);
await mkdir('public/showcase', { recursive: true });
for (const lang of ['ar', 'en']) {
  const pictures = await page.evaluate(async (samples) => {
    const [{ drawSlide }, { FONTS, lookDefaults, themeOf }] = await Promise.all([
      import('/slides-draw.js'),
      import('/squeeze/look.js'),
    ]);
    await Promise.all([400, 500, 600, 700].map((w) => document.fonts.load(`${w} 20px Alexandria`, 'أب ab')));
    await document.fonts.ready;
    return samples.map(([theme, slide]) => {
      const canvas = document.createElement('canvas');
      canvas.width = 800;
      canvas.height = 450;
      drawSlide(
        canvas,
        slide,
        '',
        { ...lookDefaults, size: 100, brand: true, numbers: false },
        themeOf({ theme }),
        FONTS.display,
      );
      return [theme, canvas.toDataURL('image/webp', 0.82).split(',')[1]];
    });
  }, samplesIn(lang));
  for (const [name, data] of pictures)
    await writeFile(`public/showcase/${name}-${lang}.webp`, Buffer.from(data, 'base64'));
}
await page.setContent(`<link href="https://fonts.googleapis.com/css2?family=Alexandria:wght@500;700&display=swap" rel="stylesheet"><style>
*{box-sizing:border-box;margin:0}body{width:1200px;height:630px;padding:72px;background:#0f1612;color:#e8eee5;font-family:Alexandria;direction:rtl;display:grid;align-content:space-between}
h1{font-size:62px;line-height:1.5;font-weight:700}p{font-size:34px;line-height:1.7;color:#c9d3c6}.top{display:flex;align-items:center;justify-content:space-between;direction:ltr;font-size:30px;font-weight:700;letter-spacing:.04em}.top b{color:#e6b964}svg{width:84px}</style>
<div class="top"><span>CAPITAL <b>SCIENCE</b></span><svg viewBox="0 0 64 64"><rect width="64" height="64" rx="16" fill="#e6b964"/><ellipse cx="32" cy="32" rx="22" ry="9" fill="none" stroke="#1b140566" stroke-width="2.5" transform="rotate(-32 32 32)"/><path d="M41.5 22.5A13.5 13.5 0 1 0 41.5 41.5" fill="none" stroke="#1b1405" stroke-width="5.5" stroke-linecap="round"/><circle cx="47" cy="17" r="4.5" fill="#1b1405"/></svg></div>
<h1>كل ما تحتاجه في كلية العلوم،<br>في مكان واحد</h1><p>جروبات المواد، ملفات المحاضرات، والإرشاد الأكاديمي</p>`);
await page.evaluate(() => document.fonts.ready);
await page.waitForTimeout(500);
await page.screenshot({ path: 'public/icons/share.png' });
await browser.close();
