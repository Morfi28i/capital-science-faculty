# Stack decisions (`TECH_AUDIT_AND_STANDARDS.md`)

One-time audit, 2026-12-26. The comparison weighs published properties of each option against this project's limits (zero cost, one maintainer, weak phones, Arabic first). Alternatives were not built and benchmarked here. Reopen a row only when its "Reopen when" happens.

| Layer | Chosen | Compared with | Why | Reopen when |
| :--- | :--- | :--- | :--- | :--- |
| Pages | Plain JavaScript modules | React/Next.js, Svelte, Astro, Vue | Working code, no framework to download, about 36 KB of compressed code to open a page | Several developers join |
| Bundling | esbuild | Vite, Rollup, Parcel, no build | One dependency, under a second, splits code per page | A needed feature is missing |
| Styles | Ordered CSS files with tokens | Tailwind, Sass, CSS Modules, CSS-in-JS | Existing design system, native `light-dark()` | The cascade becomes hard to follow |
| API | Node `http` | Express, Fastify, Hono, Go | Few routes, no extra packages to patch | More than about 60 routes |
| API host | Render free | Vercel Functions, Cloudflare Workers, Fly.io, Firebase App Hosting | Long uploads and a background queue at no cost. Weak point: it sleeps, so pages draw from published copies | It is dropped or limited |
| Page host | Vercel | Cloudflare Pages, Netlify, GitHub Pages, Render | Already live, headers and rewrites in one file | Free limits are reached |
| Accounts | Firebase Auth | Supabase, Auth0, Clerk, own passwords | Email link and Google sign-in, free, existing accounts | SMS becomes required (paid) |
| Database | Firestore, server only | Supabase Postgres, Turso, MongoDB Atlas, SQLite on disk | Render's disk is temporary; browser access is fully denied by the rules | Daily free quota is reached |
| Library data | A JSON file in Git | Firestore, Drive API on each visit, search service, SQLite | 3,837 rows, versioned, free, validated before each commit | Over about 15,000 rows |
| Sync | GitHub Actions with OIDC | Render cron, Vercel cron, Apps Script, a home Mac | Free for a public repository, no stored secret | GitHub's limits change |
| Tests | `node:test`, Playwright | Vitest, Jest, Cypress, Mocha | Built in; a real browser for whole paths | |

## Standards
- **Speed:** Lighthouse 90 on phones is the goal. Measured results are in the release notes.
- **Security:** page policy without inline scripts, HSTS, no framing, same-origin checks on every change, sign-in limits by visitor and by network, HttpOnly strict session cookie, size limits on every body, uploads checked by type.
- **Privacy:** reports keep no account ID, IP address or query string. Error texts are masked.
- **Resilience:** a request without an answer ends after 25 seconds with a clear message; content is copied before the first change of each day.
