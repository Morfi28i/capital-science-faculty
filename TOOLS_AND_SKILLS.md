# Tools (`TOOLS_AND_SKILLS.md`)

Checked once on 2026-12-26. Read this instead of scanning again; on a new machine install what is missing first.

| Tool | Version | Used for |
| :--- | :--- | :--- |
| Node.js | 22 or newer | Server, build, tests |
| pnpm | 11.19.0 | Installing packages, always with `--frozen-lockfile --ignore-scripts` |
| esbuild | 0.28.2 | `npm run build` (development dependency only) |
| ESLint, Prettier | 9.39.5, 3.10.3 | `npm run lint`, fetched by `npx`, not installed |
| Python | 3.12 | Drive sync scripts and their 24 tests, standard library only |
| Firebase emulators + Java | any recent | Accounts and database for local browser checks |
| Playwright + Chromium | outside the repo | `tests/e2e/`, `scripts/render-images.mjs` (paths given by `PLAYWRIGHT` and `CHROMIUM`) |
| Lighthouse | outside the repo | Speed, accessibility and search scores |

## Skills that fit this project
`morfi-engineering-blueprint` (process), `functionality-planning` (before a feature), `frontend-design` and `modern-web-guidance` (before interface work).

## Not used, on purpose
The blueprint's paid security audit with many agents, and third-party skills or MCP servers that run install scripts. They need Morfi's explicit yes first.
