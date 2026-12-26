# Project rules (`AGENTS.md`)

Capital Science: the student site of the Faculty of Science. These rules come from `morfi-engineering-blueprint`, filled in for this project.

## Before writing code
1. Read [PROJECT_STATUS.md](PROJECT_STATUS.md) (open work), [SHORTCUTS.md](SHORTCUTS.md) (where things are) and [TECH_AUDIT_AND_STANDARDS.md](TECH_AUDIT_AND_STANDARDS.md) (decided stack). The stack was chosen once; do not re-audit it every session.
2. Think through angles, edge cases and side effects, then log the request in `PROJECT_STATUS.md` with a priority (P0, P1, P2) and a job title.
3. Read [TOOLS_AND_SKILLS.md](TOOLS_AND_SKILLS.md) once when you start in a new environment.

## Hard limits
- **Nothing goes live without Morfi's yes.** Show it on localhost first. A push to `main` deploys both hosts.
- **Free tiers only.** Never add a card or billing to any provider.
- Never print, commit or ask in chat for a secret. Keys live in the hosts' settings and in ignored `.env` files.
- Never collect a student's Google password or cookies.
- The Drive catalog (`data/drive-catalog.json`) is written by the sync job only.

## Every change
- **One source of truth:** page titles in `server/pages.js`, security headers in `vercel.json`, site data shape in `server/site-payload.js`.
- **Five states:** ideal, empty, loading, error, partial. The API host sleeps, so a page must draw without it.
- Arabic and English, light and dark, phone and desktop. WCAG AA contrast, visible focus, reduced motion respected.
- Files stay under 1000 lines (a test enforces it).
- Untrusted input is limited in size and type, checked on the server, and escaped with `esc`, `attr` or `safeHref` on the page.
- An inline script or event handler is blocked by the page policy. If the script in `index.html` changes, a test prints the new hash for `vercel.json`.
- Update `SHORTCUTS.md` when a symbol moves (a test checks it).

## Before a release
`npm run verify`, then the browser checks in `tests/e2e/`, then release notes in `docs/releases/`. After it is live: `npm run build && npm run verify -- --live`. Report only what was really checked, and name what was not.

## Site rules from Morfi
Motion with purpose, an "About the developer" page, and the footer credit "Designed & developed by Morfi" linking to the portfolio.
