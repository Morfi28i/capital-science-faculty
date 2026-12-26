// Builds the live site into dist/: bundled and minified scripts and styles, the public Firebase settings, and the
// first-visit copy of the site data. The local server (npm run dev) serves the sources directly instead.
import { cp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build, transform } from 'esbuild';
import { siteStyle } from './server/assets.js';
import { pageHtml, pages, robotsTxt, sitemapXml } from './server/pages.js';
import { siteSnapshots } from './server/site-payload.js';

const root = path.dirname(fileURLToPath(import.meta.url)),
  from = path.join(root, 'public'),
  out = path.join(root, 'dist');
// Bundled into app.js, admin.js and assets/, so their sources are not published separately.
const bundled =
  /^(app|admin|slides|slides-draw|firebase-auth|adhkar|motion|glass|glass-motion|facts)\.js$|^(site|dash|squeeze)$/;

let config = {};
try {
  config = JSON.parse(process.env.FIREBASE_WEBAPP_CONFIG || '{}');
} catch {
  throw new Error('FIREBASE_WEBAPP_CONFIG must be valid JSON when provided.');
}
config = {
  apiKey: config.apiKey || process.env.FIREBASE_API_KEY,
  authDomain: config.authDomain || process.env.FIREBASE_AUTH_DOMAIN,
  projectId: config.projectId || process.env.FIREBASE_PROJECT_ID,
  appId: config.appId || process.env.FIREBASE_APP_ID,
  messagingSenderId: config.messagingSenderId || process.env.FIREBASE_MESSAGING_SENDER_ID,
};
const accounts = Object.values(config).every(Boolean);

await rm(out, { recursive: true, force: true });
await cp(from, out, {
  recursive: true,
  filter: (file) => {
    const rel = path.relative(from, file);
    return !bundled.test(rel) && !rel.startsWith('uploads') && !rel.endsWith('.DS_Store');
  },
});
if (accounts) await writeFile(path.join(out, 'firebase-config.json'), JSON.stringify(config));
else console.warn('Firebase web config was not supplied; verified account features will stay disabled.');

await build({
  entryPoints: [path.join(from, 'app.js'), path.join(from, 'admin.js')],
  outdir: out,
  bundle: true,
  splitting: true,
  format: 'esm',
  minify: true,
  target: 'es2022',
  charset: 'utf8',
  chunkNames: 'assets/[name]-[hash]',
  plugins: [
    {
      name: 'site-root',
      setup: (b) =>
        b.onResolve({ filter: /^\// }, (args) =>
          args.kind === 'entry-point' ? null : { path: path.join(from, args.path.split('?')[0]) },
        ),
    },
  ],
  external: ['https://*'],
  logLevel: 'warning',
});
const { code } = await transform(await siteStyle(root), { loader: 'css', minify: true, charset: 'utf8' });
await writeFile(path.join(out, 'style.css'), code);

// One HTML file per page, each with its own title, description and address, plus the not-found page Vercel serves.
const template = await readFile(path.join(from, 'index.html'), 'utf8');
for (const route of Object.keys(pages))
  await writeFile(
    path.join(out, route === '/' ? 'index.html' : `${route.slice(1)}.html`),
    pageHtml(template, route),
  );
await writeFile(path.join(out, '404.html'), pageHtml(template, null));
await writeFile(path.join(out, 'robots.txt'), robotsTxt);
await writeFile(path.join(out, 'sitemap.xml'), sitemapXml);

const readJson = async (file) => JSON.parse(await readFile(path.join(root, 'data', file), 'utf8'));
const { light, full } = siteSnapshots(
  await readJson('site.json'),
  await readJson('drive-catalog.json'),
  accounts,
);
await mkdir(path.join(out, 'snapshot'), { recursive: true });
await writeFile(path.join(out, 'snapshot/site.json'), JSON.stringify(light));
await writeFile(path.join(out, 'snapshot/full.json'), JSON.stringify(full));
console.log(`Built dist/ (${full.driveCount} library items, accounts ${accounts ? 'on' : 'off'}).`);
