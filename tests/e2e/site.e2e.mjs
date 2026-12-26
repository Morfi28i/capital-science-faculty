// Opens the site in a real browser and checks every page on a phone and a desktop, in both languages and themes.
//   PLAYWRIGHT=/path/to/playwright-core CHROMIUM=/path/to/chromium node tests/e2e/site.e2e.mjs http://localhost:3001
// ADMIN_PASSWORD (a local test password) adds the dashboard. SHOTS=folder keeps screenshots.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT || 'playwright-core');
const origin = process.argv[2] || 'http://localhost:3001',
  shots = process.env.SHOTS;
assert.match(
  origin,
  /^http:\/\/localhost:/,
  'These checks send reports and change content, so they run only locally',
);
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM });
let failed = 0,
  passed = 0;
async function check(name, run) {
  try {
    await run();
    passed++;
    console.log(`ok    ${name}`);
  } catch (error) {
    failed++;
    console.log(`FAIL  ${name}\n      ${String(error.message).split('\n').slice(0, 6).join('\n      ')}`);
  }
}
// A page that collects everything the browser complains about.
async function open({
  width = 390,
  height = 844,
  lang = 'ar',
  theme = 'light',
  storage = {},
  ...options
} = {}) {
  const context = await browser.newContext({
      viewport: { width, height },
      serviceWorkers: 'block',
      ...options,
    }),
    page = await context.newPage();
  page.problems = [];
  page.on('pageerror', (error) => page.problems.push(error.message));
  page.on('console', (message) => message.type() === 'error' && page.problems.push(message.text()));
  await context.addInitScript(
    (values) => Object.entries(values).forEach(([k, v]) => localStorage.setItem(k, v)),
    { 'cs-lang': lang, 'cs-theme': theme, 'cs-onboarding-done': '1', ...storage },
  );
  return page;
}
const closeSignup = (page) =>
  page.evaluate(() => {
    document.querySelectorAll('.onboarding').forEach((el) => el.remove());
    document.body.classList.remove('no-scroll');
  });
const routes = ['/', '/subjects', '/lectures', '/slides', '/advising', '/official', '/developer', '/profile'];

for (const [size, width, height] of [
  ['phone', 390, 844],
  ['desktop', 1366, 860],
])
  for (const [lang, theme] of [
    ['ar', 'light'],
    ['en', 'dark'],
  ])
    await check(`${size} ${lang} ${theme}: every page draws, fits and raises no error`, async () => {
      const page = await open({ width, height, lang, theme });
      for (const route of routes) {
        await page.goto(origin + route);
        await page.waitForSelector('#page h1');
        await page.waitForTimeout(700);
        await closeSignup(page);
        const state = await page.evaluate(() => ({
          h1: document.querySelectorAll('#page h1').length,
          overflow: document.documentElement.scrollWidth - innerWidth,
          main: document.querySelectorAll('main').length,
          title: document.title,
          dir: document.documentElement.dir,
        }));
        assert.equal(state.h1, 1, `${route} h1`);
        assert.equal(state.main, 1, `${route} main`);
        assert.ok(state.overflow <= 0, `${route} is ${state.overflow}px too wide`);
        assert.equal(state.dir, lang === 'ar' ? 'rtl' : 'ltr');
        if (shots)
          await page.screenshot({
            path: `${shots}/${size}-${lang}-${route.slice(1) || 'home'}.png`,
            fullPage: route !== '/lectures',
          });
      }
      assert.deepEqual(page.problems, []);
      await page.context().close();
    });

await check('search and filters work on groups and on the lecture library', async () => {
  const page = await open();
  await page.goto(`${origin}/subjects`);
  await page.waitForSelector('.group-card');
  await page.waitForTimeout(800);
  await closeSignup(page);
  const all = await page.locator('.group-card:visible').count();
  await page.fill('#search', 'zzzz-nothing');
  await page.waitForTimeout(400);
  assert.equal(await page.locator('.group-card:visible').count(), 0);
  assert.ok(await page.locator('#no-results').isVisible());
  await page.fill('#search', '');
  await page.waitForTimeout(400);
  assert.equal(await page.locator('.group-card:visible').count(), all);
  await page.goto(`${origin}/lectures`);
  await page.waitForSelector('#drive-tree > *');
  await page.waitForTimeout(600);
  await closeSignup(page);
  const before = await page.locator('#drive-tree').innerText();
  await page.fill('#search', 'chapter');
  await page.waitForTimeout(700);
  assert.notEqual(await page.locator('#drive-tree').innerText(), before);
});
await check('the glass drop can be dragged to another page, and a drag back home opens nothing', async () => {
  const page = await open({ width: 1366 });
  await page.goto(`${origin}/subjects`);
  await page.waitForSelector('.nav-drop');
  await page.waitForTimeout(700);
  await closeSignup(page);
  const centre = async (path) => {
    const box = await page.locator(`.topbar .nav a[href="${path}"]`).boundingBox();
    return [box.x + box.width / 2, box.y + box.height / 2];
  };
  const drag = async (...paths) => {
    await page.mouse.move(...(await centre(paths[0])));
    await page.mouse.down();
    for (const path of paths.slice(1)) await page.mouse.move(...(await centre(path)), { steps: 10 });
    await page.mouse.up();
    await page.waitForTimeout(900);
    return new URL(page.url()).pathname;
  };
  assert.equal(await drag('/subjects', '/lectures', '/subjects'), '/subjects');
  assert.equal(await page.locator('.nav.is-held').count(), 0);
  assert.equal(await drag('/subjects', '/official'), '/official');
  assert.equal(await page.locator('.topbar .nav [aria-current=page]').getAttribute('href'), '/official');
  assert.deepEqual(page.problems, []);
});
await check('moving between pages keeps the shell and the back button works', async () => {
  const page = await open({ width: 1366 });
  await page.goto(origin);
  await page.waitForSelector('#page h1');
  await page.waitForTimeout(700);
  await closeSignup(page);
  await page.click('.nav [data-route="/subjects"]');
  await page.waitForSelector('.group-card');
  assert.ok(page.url().endsWith('/subjects'));
  assert.match(await page.getAttribute('link[rel=canonical]', 'href'), /\/subjects$/);
  await page.goBack();
  await page.waitForSelector('.hero');
  assert.deepEqual(page.problems, []);
});
await check('a first visit draws even when the API is asleep', async () => {
  const page = await open();
  await page.route('**/api/**', () => {});
  for (const [route, wanted] of [
    ['/', '.hero'],
    ['/subjects', '.group-card'],
    ['/lectures', '#drive-tree > *'],
  ]) {
    await page.goto(origin + route);
    await page.waitForSelector(wanted, { timeout: 5000 });
    await page.evaluate(() =>
      ['cs-site-cache', 'cs-site-light'].forEach((key) => localStorage.removeItem(key)),
    );
  }
});
await check('the lecture library is downloaded only when the lecture page opens', async () => {
  const page = await open(),
    asked = [];
  page.on('request', (request) => /full\.json|\/api\/site$/.test(request.url()) && asked.push(request.url()));
  await page.goto(`${origin}/official`);
  await page.waitForSelector('#page h1');
  await page.waitForTimeout(1200);
  await closeSignup(page);
  assert.deepEqual(asked, []);
  await page.evaluate(() => document.querySelector('.foot-links [data-route="/lectures"]').click());
  await page.waitForSelector('#drive-tree > *');
  await page.reload();
  await page.waitForSelector('#drive-tree > *');
  assert.ok(asked.length);
  assert.deepEqual(page.problems, []);
});
await check('when nothing loads the page says so and "try again" recovers', async () => {
  const page = await open();
  let broken = true;
  await page.route(/\/(api|snapshot)\//, (route) => (broken ? route.abort() : route.continue()));
  await page.goto(`${origin}/lectures`);
  await page.waitForSelector('.load-failed');
  await closeSignup(page);
  broken = false;
  await page.click('[data-reload]');
  await page.waitForSelector('#drive-tree > *');
});
await check('losing the connection shows a notice and it leaves by itself', async () => {
  const page = await open();
  await page.goto(`${origin}/subjects`);
  await page.waitForSelector('.group-card');
  await page.context().setOffline(true);
  await page.waitForSelector('.offline-bar');
  await page.context().setOffline(false);
  await page.waitForSelector('.offline-bar', { state: 'detached' });
});
const marker = `اختبار بلاغ ${Date.now()}`;
await check('a problem report is checked, sent and confirmed; the text survives a failure', async () => {
  const page = await open();
  await page.goto(`${origin}/official`);
  await page.waitForSelector('#page h1');
  await page.waitForTimeout(800);
  await closeSignup(page);
  await page.click('.foot-report');
  await page.click('.report-dialog [type=submit]');
  assert.ok(await page.locator('.report-error').innerText());
  await page.fill('.report-dialog textarea', marker);
  await page.route('**/api/report', (route) => route.abort());
  await page.click('.report-dialog [type=submit]');
  await page.waitForFunction(() => /متبعتش/.test(document.querySelector('.report-error').textContent));
  assert.equal(await page.inputValue('.report-dialog textarea'), marker);
  if (shots) await page.screenshot({ path: `${shots}/report.png` });
  await page.unroute('**/api/report');
  await page.click('.report-dialog [type=submit]');
  await page.waitForSelector('.report-dialog', { state: 'detached' });
  await page.click('.foot-report');
  await page.keyboard.press('Escape');
  await page.waitForSelector('.report-dialog', { state: 'detached' });
});
if (process.env.ADMIN_PASSWORD)
  await check('the dashboard signs in, opens every section and shows the report', async () => {
    const page = await open({ width: 1366 });
    await page.goto(`${origin}/admin`);
    await page.fill('input[name=password]', 'wrong-one');
    await page.keyboard.press('Enter');
    await page.waitForSelector('[role=alert]:not(:empty)');
    page.problems.length = 0; // the browser logs the refused password as a failed request
    await page.fill('input[name=password]', process.env.ADMIN_PASSWORD);
    await page.keyboard.press('Enter');
    await page.waitForSelector('.admin-layout');
    const kinds = await page.$$eval('.admin-layout [data-kind]', (all) => [
      ...new Set(all.map((x) => x.dataset.kind)),
    ]);
    assert.ok(kinds.includes('health'), kinds.join());
    for (const kind of kinds) {
      await page.click(`.admin-layout [data-kind="${kind}"]`);
      await page.waitForSelector('.admin-main h1');
      await page.waitForTimeout(900);
      if (shots) await page.screenshot({ path: `${shots}/admin-${kind}.png`, fullPage: true });
    }
    await page.click('.admin-layout [data-kind="health"]');
    const row = page.locator('.health-row', { hasText: marker });
    await row.waitFor();
    await row.locator('button').click();
    await row.waitFor({ state: 'detached' });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.waitForTimeout(300);
    if (shots) await page.screenshot({ path: `${shots}/admin-health-phone.png` });
    assert.ok(
      await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
      'health fits a phone',
    );
    assert.deepEqual(page.problems, []);
  });
await browser.close();
console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
