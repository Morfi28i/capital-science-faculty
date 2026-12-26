// Before a release:  npm run verify            runs lint, build, tests and a secret scan of the files Git tracks.
// After it is live:  npm run verify -- --live  checks the public site itself: pages, headers, API, version of the code.
import { execFileSync, spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import { readFileSync } from 'node:fs';
import { pages, SITE_URL } from '../server/pages.js';

let failed = 0;
const report = (name, ok, detail = '') => {
  if (!ok) failed++;
  console.log(`${ok ? 'ok  ' : 'FAIL'}  ${name}${detail ? ` (${detail})` : ''}`);
};

if (process.argv.includes('--live')) {
  const get = (path) => fetch(SITE_URL + path, { signal: AbortSignal.timeout(90_000) });
  const expected = JSON.parse(readFileSync('vercel.json', 'utf8')).headers[0].headers;
  for (const [route, page] of Object.entries(pages)) {
    const response = await get(route),
      html = await response.text();
    report(
      `page ${route}`,
      response.status === 200 && html.includes(`<title>${page.title}</title>`),
      response.status,
    );
  }
  const home = await get('/');
  for (const { key, value } of expected) report(`header ${key}`, home.headers.get(key) === value);
  report('unknown page is a 404', (await get('/no-such-page')).status === 404);
  const hash = (text) => crypto.createHash('sha256').update(text).digest('hex').slice(0, 12);
  for (const file of ['app.js', 'admin.js', 'style.css'])
    report(
      `${file} is the code of this checkout`,
      hash(await (await get(`/${file}`)).text()) === hash(readFileSync(`dist/${file}`, 'utf8')),
    );
  const health = await (await get('/api/health')).json().catch(() => ({}));
  report('API and database answer', health.ok === true && health.firebase === true);
  report('dashboard data is closed to visitors', (await get('/api/admin/users')).status === 401);
} else {
  for (const step of ['lint', 'build', 'test'])
    report(
      `npm run ${step}`,
      spawnSync('npm', ['run', step], { stdio: ['ignore', 'ignore', 'inherit'] }).status === 0,
    );
  const secret =
    /AIza[\w-]{35}|gh[pousr]_\w{36}|github_pat_\w{60,}|sk-[\w-]{32,}|re_\w{20,}|GOCSPX-[\w-]{20,}|-----BEGIN [A-Z ]*PRIVATE KEY-----/;
  const files = execFileSync('git', ['ls-files', '-co', '--exclude-standard', '-z'], {
    encoding: 'utf8',
  }).split('\0');
  const leaks = files.filter((file) => {
    if (!file || /^(outputs|\.claude|public\/vendor)\//.test(file)) return false;
    try {
      return secret.test(readFileSync(file, 'utf8'));
    } catch {
      return false;
    }
  });
  report('no secret in the files Git would publish', !leaks.length, leaks.join(', '));
}
console.log(failed ? `\n${failed} check(s) failed` : '\nEverything passed');
process.exit(failed ? 1 : 0);
