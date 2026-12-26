// Runs the real server, without Firebase and on a free port, and checks what it must refuse as well as what it serves.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createServer } from 'node:net';
import { after, before, test } from 'node:test';

const password = 'local-test-only-1';
let base, child;
before(async () => {
  const port = await new Promise((resolve) => {
    const probe = createServer().listen(0, () => {
      const { port } = probe.address();
      probe.close(() => resolve(port));
    });
  });
  base = `http://localhost:${port}`;
  child = spawn(process.execPath, ['server.js'], {
    env: { PATH: process.env.PATH, PORT: port, ADMIN_PASSWORD: password, ADMIN_SESSION_SECRET: 'test' },
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  await new Promise((resolve) => child.stdout.once('data', resolve));
});
after(() => child.kill());

const call = (path, options = {}) => fetch(base + path, { redirect: 'manual', ...options });
const send = (path, data, headers = {}) =>
  call(path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Origin: base, ...headers },
    body: typeof data === 'string' ? data : JSON.stringify(data),
  });

test('every page answers with its own title, address and policy', async () => {
  const { pages } = await import('../server/pages.js');
  for (const [route, page] of Object.entries(pages)) {
    const response = await call(route),
      html = await response.text();
    assert.equal(response.status, 200, route);
    assert.ok(html.includes(`<title>${page.title}</title>`), route);
    assert.equal(html.includes('rel="canonical"'), !page.private, route);
    assert.match(response.headers.get('content-security-policy'), /object-src 'none'/);
    assert.equal(response.headers.get('x-frame-options'), 'DENY');
    assert.match(response.headers.get('strict-transport-security'), /max-age=\d+/);
  }
});
test('unknown pages get the not-found page with a 404', async () => {
  const response = await call('/no-such-page');
  assert.equal(response.status, 404);
  assert.match(await response.text(), /noindex/);
  assert.equal((await call('/no-such-file.js')).status, 404);
});
test('robots.txt, sitemap.xml, the stylesheet and the first-visit copies are served', async () => {
  assert.match(await (await call('/robots.txt')).text(), /Disallow: \/admin/);
  const map = await (await call('/sitemap.xml')).text();
  assert.match(map, /\/lectures<\/loc>/);
  assert.doesNotMatch(map, /profile|admin/);
  assert.match((await call('/style.css')).headers.get('content-type'), /text\/css/);
  const light = await (await call('/snapshot/site.json')).json(),
    full = await (await call('/snapshot/full.json')).json();
  assert.equal(light.partial, true);
  assert.equal(light.driveFiles, undefined);
  assert.equal(light.driveCount, full.driveFiles.length);
  const api = await (await call('/api/site')).json();
  assert.equal(api.driveCount, full.driveCount);
  const small = await (await call('/api/site?light=1')).json();
  assert.deepEqual(small, light);
});
test('files outside public/ cannot be read', async () => {
  for (const path of [
    '/..%2fserver.js',
    '/%2e%2e/%2e%2e/package.json',
    '/..%5cserver.js',
    '/%2e%2e%2fdata%2fsite.json',
  ]) {
    const response = await call(path);
    assert.notEqual(response.status, 200, path);
    assert.doesNotMatch(await response.text(), /createServer|firebase-admin/, path);
  }
  assert.equal((await call('/%')).status, 400);
});
test('dashboard data needs a session, whatever cookie is sent', async () => {
  const paths = [
    'users',
    'threads',
    'subjects',
    'audience',
    'slides',
    'gmail',
    'sync/status',
    'reports',
    'copies',
    'backup',
  ];
  for (const cookie of [
    '',
    'admin_session=x',
    'admin_session=a.9999999999999.b',
    `admin_session=${'a'.repeat(5000)}`,
  ])
    for (const path of paths)
      assert.equal(
        (await call(`/api/admin/${path}`, { headers: { cookie } })).status,
        401,
        `${path} ${cookie.slice(0, 40)}`,
      );
});
test('requests from another site are blocked', async () => {
  const foreign = { Origin: 'https://evil.example' };
  assert.equal((await send('/api/admin/login', { password }, foreign)).status, 403);
  assert.equal((await send('/api/admin/logout', {}, foreign)).status, 403);
  assert.equal((await send('/api/report', { message: 'hello there' }, foreign)).status, 403);
  assert.equal((await send('/api/report', { message: 'hello there' }, { Origin: 'null' })).status, 403);
});
test('bad bodies are refused without breaking the server', async () => {
  for (const data of ['', '[]', 'null', '{', '"x"'])
    assert.ok([400, 401].includes((await send('/api/admin/login', data)).status), data);
  assert.equal(
    (await send('/api/admin/login', JSON.stringify({ password: 'x'.repeat(10_000) }))).status,
    413,
  );
  assert.equal((await call('/api/health')).status, 200);
});
test('a session works, is HttpOnly and cannot be edited', async () => {
  const response = await send('/api/admin/login', { password }, { 'x-forwarded-for': '10.0.0.9' });
  assert.equal(response.status, 200);
  const cookie = response.headers.get('set-cookie');
  assert.match(cookie, /HttpOnly; SameSite=Strict/);
  const session = cookie.split(';')[0];
  assert.equal((await call('/api/admin/subjects', { headers: { cookie: session } })).status, 200);
  const [token, issued, signature] = session.split('=')[1].split('.');
  const later = `admin_session=${token}.${Number(issued) + 1}.${signature}`;
  assert.equal((await call('/api/admin/subjects', { headers: { cookie: later } })).status, 401);
  const bad = await send(
    '/api/admin/subjects',
    { title: 'x', url: 'javascript:alert(1)' },
    { cookie: session },
  );
  assert.equal(bad.status, 400);
});
test('a database that does not answer gives a clear reply, not an endless wait', async () => {
  const port = Number(new URL(base).port) + 1,
    slow = spawn(process.execPath, ['server.js'], {
      env: {
        PATH: process.env.PATH,
        PORT: port,
        API_DEADLINE_MS: 1500,
        FIREBASE_AUTH_EMULATOR_HOST: '127.0.0.1:1',
        FIRESTORE_EMULATOR_HOST: '127.0.0.1:1',
        FIREBASE_CONFIG: '{"projectId":"demo-dead"}',
        FIREBASE_PROJECT_ID: 'demo-dead',
        FIREBASE_API_KEY: 'demo',
        FIREBASE_AUTH_DOMAIN: 'demo-dead.firebaseapp.com',
        FIREBASE_APP_ID: '1:1:web:1',
        FIREBASE_MESSAGING_SENDER_ID: '1',
      },
      stdio: ['ignore', 'pipe', 'ignore'],
    });
  try {
    await new Promise((resolve) => slow.stdout.once('data', resolve));
    const response = await fetch(`http://localhost:${port}/api/report`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: `http://localhost:${port}` },
      body: JSON.stringify({ message: 'the page is broken' }),
      signal: AbortSignal.timeout(10_000),
    });
    assert.equal(response.status, 503);
    assert.match((await response.json()).error, /جرّب تاني/);
  } finally {
    slow.kill();
  }
});
// Last, because it uses up this machine's sign-in attempts.
test('guessing the password is stopped, even with made-up addresses', async () => {
  let refused = 0;
  for (let i = 0; i < 60; i++) {
    const response = await send(
      '/api/admin/login',
      { password: `guess-${i}` },
      { 'x-forwarded-for': `10.1.${i}.1` },
    );
    if (response.status === 429) refused++;
  }
  assert.ok(refused >= 20, `only ${refused} of 60 guesses were refused`);
});
