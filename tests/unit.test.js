import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { test } from 'node:test';
import { pageHtml, pages } from '../server/pages.js';
import { maskPrivate } from '../server/reports.js';
import { sitePayload, siteSnapshots } from '../server/site-payload.js';

const read = (file) => readFileSync(new URL(`../${file}`, import.meta.url), 'utf8');
const vercel = JSON.parse(read('vercel.json'));
const policy = vercel.headers[0].headers.find((h) => h.key === 'Content-Security-Policy').value;

test('the page policy allows exactly the inline script index.html has', () => {
  const inline = [...read('public/index.html').matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]);
  assert.equal(inline.length, 1);
  const hash = crypto.createHash('sha256').update(inline[0]).digest('base64');
  assert.ok(policy.includes(`'sha256-${hash}'`), `put 'sha256-${hash}' in vercel.json`);
  assert.doesNotMatch(policy, /script-src[^;]*'unsafe-(inline|eval)'/);
  assert.doesNotMatch(read('public/admin.html'), /<script(?![^>]*src=)/);
});
test('no page code uses inline event handlers, which the policy would block', () => {
  for (const dir of ['public', 'public/site', 'public/dash', 'public/squeeze'])
    for (const file of readdirSync(new URL(`../${dir}`, import.meta.url)).filter((f) =>
      /\.(js|html)$/.test(f),
    ))
      assert.doesNotMatch(
        read(`${dir}/${file}`),
        /<[^>]*\son(click|load|error|input|submit)=/,
        `${dir}/${file}`,
      );
});
test('Vercel has a rule for every page', () => {
  const rules = new Set(vercel.rewrites.map((r) => r.source));
  for (const route of Object.keys(pages)) assert.ok(route === '/' || rules.has(route), route);
});
test('page tags are escaped and unknown pages are hidden from search', () => {
  assert.match(pageHtml('<!-- page -->', '/subjects'), /canonical" href="[^"]+\/subjects"/);
  assert.match(pageHtml('<!-- page -->', '/"><script>'), /noindex/);
  assert.doesNotMatch(pageHtml('<!-- page -->', '/"><script>'), /<script>/);
});
test('error reports lose emails, numbers, tokens and query strings', () => {
  const masked = maskPrivate(
    'fail a.b@mail.com +20 100 123 4567 /x?code=abc eyJhbGciOiJSUzI1NiIsImtpZCI6IjEyMzQ1Njc4',
  );
  assert.equal(masked, 'fail [email] [number] /x [token]');
});
test('a lecture entry that repeats a Drive year root is listed once', () => {
  const catalog = [{ id: 'r', type: 'folder', note: 'Year root', url: 'https://drive/root' }],
    db = {
      subjects: [],
      lectures: [
        { id: 'same', url: 'https://drive/root' },
        { id: 'extra', url: 'https://drive/other', category: 'x' },
      ],
    };
  assert.deepEqual(
    sitePayload(db, catalog).driveFiles.map((item) => item.id),
    ['r', 'extra'],
  );
  const { light, full } = siteSnapshots(db, catalog, true);
  assert.equal(light.driveCount, full.driveFiles.length);
  assert.deepEqual(light.contacts, []);
});
test('no source file grows past 1000 lines', () => {
  const dirs = [
    '.',
    'server',
    'server/slides',
    'public',
    'public/site',
    'public/dash',
    'public/squeeze',
    'styles',
    'scripts',
  ];
  for (const dir of dirs)
    for (const file of readdirSync(new URL(`../${dir}/`, import.meta.url)).filter((f) =>
      /\.(js|css|mjs)$/.test(f),
    ))
      assert.ok(read(`${dir}/${file}`).split('\n').length <= 1000, `${dir}/${file}`);
});
test('SHORTCUTS.md points at files and symbols that exist', () => {
  const rows = [...read('SHORTCUTS.md').matchAll(/\]\(([^)]+)\) \| (.+) \|/g)];
  assert.ok(rows.length > 30);
  for (const [, file, symbols] of rows)
    for (const [, name] of symbols.matchAll(/`([^`]+)`/g))
      assert.ok(read(file).includes(name), `${file}: ${name}`);
});
