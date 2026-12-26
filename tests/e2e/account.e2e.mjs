// A student's whole path on the local Firebase emulators: sign up by email, profile, slides from a text file, sign out,
// sign in again. Then the dashboard's content copies: add, restore, and check that students see the restored content.
//   PLAYWRIGHT=… CHROMIUM=… ADMIN_PASSWORD=… node tests/e2e/account.e2e.mjs http://localhost:3001
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { writeFile } from 'node:fs/promises';

const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT || 'playwright-core');
const origin = process.argv[2] || 'http://localhost:3001',
  authEmulator = 'http://127.0.0.1:9099';
assert.match(
  origin,
  /^http:\/\/localhost:/,
  'This test creates accounts and changes content, so it runs only locally',
);
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM }),
  context = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block' }),
  page = await context.newPage(),
  problems = [];
page.on('pageerror', (error) => problems.push(error.message));
page.on('console', (message) => message.type() === 'error' && problems.push(message.text()));
const step = (name) => console.log(`ok    ${name}`);
const email = `student${Date.now()}@example.com`,
  password = `Local${Date.now()}`;

await page.goto(origin);
await page.click('.onboarding #begin');
await page.click('[data-method=email]');
await page.fill('#email-form input[type=email]', email);
await page.click('#email-form [type=submit]');
await page.waitForSelector('#resend-link');
const { oobCodes } = await (await fetch(`${authEmulator}/emulator/v1/projects/demo-capital/oobCodes`)).json(),
  { oobCode } = oobCodes.filter((code) => code.email === email).at(-1);
await page.goto(`${origin}/?mode=signIn&oobCode=${encodeURIComponent(oobCode)}&apiKey=demo-key&lang=ar`);
await page.waitForSelector('#password-form');
step('email link signs the student in');
await page.fill('[name=password]', password);
await page.fill('[name=confirmPassword]', password);
await page.click('#password-form [type=submit]');
await page.waitForSelector('#details-form');
await page.fill('[name=firstName]', 'سارة');
await page.fill('[name=fatherName]', 'أحمد');
await page.fill('[name=lastName]', 'علي');
await page.click('.choice-pill:first-of-type');
await page.click('#details-form [type=submit]');
await page.click('#skip-photo');
await page.click('#enter-site');
await page.waitForSelector('.onboarding', { state: 'detached' });
step('password, details and photo steps create the account');
await page.goto(`${origin}/profile`);
await page.waitForSelector('.profile-hero');
assert.match(await page.locator('#page').innerText(), /سارة/);
await page.goto(`${origin}/slides`);
await page.waitForTimeout(1500);
const agree = page.locator('.slides-dialog button, [data-consent=yes]').first();
if (await agree.isVisible().catch(() => false)) await agree.click();
const lecture = `${tmpdir()}/lecture.txt`;
await writeFile(
  lecture,
  'Newton laws of motion. An object at rest stays at rest unless a force acts on it. '.repeat(30),
);
await page.setInputFiles('#slides-file', lecture);
await page.waitForTimeout(800);
await page.click('#slides-go');
await page.waitForSelector('#slides-viewer canvas, #slides-history button', { timeout: 90_000 });
step('a lecture becomes slides (test model)');
if (process.env.SHOTS)
  await page.screenshot({ path: `${process.env.SHOTS}/slides-made.png`, fullPage: true });
await page.goto(`${origin}/profile`);
await page.locator('.profile-tab').last().click();
await page.locator('#logout:visible, [data-logout]:visible').first().click();
await page.waitForFunction(() => !localStorage.getItem('cs-profile'));
await page.goto(origin);
await page.evaluate(() => sessionStorage.clear());
await page.reload();
await page.click('.onboarding #begin');
await page.click('[data-method=email]');
await page.fill('#email-form input[type=email]', email);
await page.click('#email-form [type=submit]');
await page.waitForSelector('#login-form');
await page.fill('#login-form [name=password]', password);
await page.click('#login-form [type=submit]');
await page.waitForFunction(() => localStorage.getItem('cs-profile'));
step('sign out, then sign in with the password');
// The bar shrinks on the way down; the notifications that hang from it have to stay on the screen.
await page.waitForTimeout(1500);
await page.goto(origin);
await page.waitForSelector('#inbox-btn');
await page.waitForTimeout(1500);
for (let i = 0; i < 6; i++) {
  await page.evaluate(() => window.scrollBy(0, 80));
  await page.waitForTimeout(40);
}
await page.waitForTimeout(1200);
await page.click('#inbox-btn');
await page.waitForTimeout(1500);
const place = await page.evaluate(() => {
  const box = (name) => document.querySelector(name).getBoundingClientRect();
  return { bar: box('.topbar').bottom, panel: box('.inbox-pop').toJSON(), width: window.innerWidth };
});
assert.ok(
  place.panel.left >= 0 && place.panel.right <= place.width && place.panel.top >= place.bar,
  JSON.stringify(place),
);
if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/inbox-open.png` });
step('the notifications open under the bar after scrolling');
assert.deepEqual(problems, []);
step('no browser error on the whole path');

const api = async (path, method = 'GET', data, cookie = '') => {
  const response = await fetch(origin + path, {
    method,
    headers: { 'Content-Type': 'application/json', Origin: origin, cookie },
    body: data && JSON.stringify(data),
  });
  return {
    status: response.status,
    data: await response.json(),
    cookie: response.headers.get('set-cookie')?.split(';')[0],
  };
};
if (process.env.ADMIN_PASSWORD) {
  const { cookie } = await api('/api/admin/login', 'POST', { password: process.env.ADMIN_PASSWORD }),
    groups = async () => (await api('/api/site')).data.subjects.map((item) => item.title),
    before = await groups(),
    title = `مادة اختبار ${Date.now()}`;
  const added = await api(
    '/api/admin/subjects',
    'POST',
    { title, url: `https://example.com/${Date.now()}`, category: 'اختبار' },
    cookie,
  );
  assert.ok(added.status < 300, JSON.stringify(added.data));
  assert.ok((await groups()).includes(title));
  const {
    data: { copies },
  } = await api('/api/admin/copies', 'GET', null, cookie);
  assert.ok(copies.length);
  const { data: backup } = await api('/api/admin/backup', 'GET', null, cookie);
  assert.ok(JSON.stringify(backup).includes(title));
  assert.doesNotMatch(JSON.stringify(backup), /passwordHash|refreshToken|privateKey/i);
  // Today's copy is from before the day's first change, so an earlier run today may have put more in it than "before".
  assert.equal((await api('/api/admin/copies/restore', 'POST', { id: copies[0].id }, cookie)).status, 200);
  assert.ok(!(await groups()).includes(title));
  assert.equal((await api('/api/admin/copies/restore', 'POST', { id: 'no-such-copy' }, cookie)).status, 404);
  assert.ok(
    (await api('/api/admin/copies', 'GET', null, cookie)).data.copies.some((c) => c.id.startsWith('before-')),
  );
  step(`content copy, backup and restore (${before.length} groups before)`);
}
await browser.close();
