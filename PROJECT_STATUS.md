# Capital Science: status (`PROJECT_STATUS.md`)

> Rules: [AGENTS.md](AGENTS.md). Sorted P0, P1, P2. Version 2.2.0, 2026-12-26. Live: <https://capital-science-faculty.vercel.app>

## 1. In progress
Nothing.

## 2. Up next
### P0
- [ ] **T-21 Check Google sign-in under the page policy.** *Security engineer.* `vercel.json`, `public/firebase-auth.js`. The window opens on the real domain; one real sign-in is left for Morfi.

### P1
- [ ] **T-22 Bring the lecture page to 90.** *Web performance engineer.* `public/site/library.js`, `public/site/onboarding.js`. Ideas: split the library file by year; let the welcome screen wait on this page.
- [ ] **T-23 Serve the fonts from the site.** *Front-end engineer.* `public/index.html`, `styles/01-base.css`. Removes about one second of waiting on slow networks. Needs Morfi's yes to download the font files.
- [ ] **T-24 Try the site on Safari, Firefox and a real iPhone and Android.** *QA engineer.*

### P2
- [ ] **T-26 Full security audit with many agents.** *Security lead.* Costs money, so only if Morfi asks.
- [ ] **T-27 Offline use of the last opened pages.** *Front-end engineer.* `public/sw.js`. Today the last data is kept, but the page files are not.

## 3. Done (verified)
- [x] **T-01 One-time stack audit.** [TECH_AUDIT_AND_STANDARDS.md](TECH_AUDIT_AND_STANDARDS.md)
- [x] **T-02 Large files split.** Old and new server compared on 96 requests before new features were added: same answers.
- [x] **T-03 Page policy, HSTS, sign-in limits, reply time limit.** `tests/server.test.js`, `tests/unit.test.js`
- [x] **T-04 First visit without the API, loading, error and offline states.** `tests/e2e/site.e2e.mjs`
- [x] **T-05 Reports, content copies, restore, backup, dashboard section.** `tests/e2e/`
- [x] **T-06 Titles, descriptions, share picture, sitemap, robots.** `server/pages.js`
- [x] **T-07 Checks:** 18 Node tests, 24 Python tests, 13 site checks and 7 account checks in a real browser.
- [x] **T-08 Liquid glass on the floating layer.** `styles/17-glass.css`, `public/glass.js`. Readable over pure black and white, off for reduced transparency and weak devices. Speed scores were not measured again after it.
- [x] **T-20 v2.0.0 released** (`f6a0e3e`), and the automatic GitHub check fixed and passing (`75f5494`).
- [x] **T-28 v2.1.0 released: glass that moves.** `public/glass-motion.js`, `styles/17-glass.css`. Not tried on a real iPhone yet (T-24). Notes: [docs/releases/v2.1.0.md](docs/releases/v2.1.0.md)
- [x] **T-29 v2.2.0 released: drag between pages.** `public/glass-motion.js`. Not tried with a real finger yet (T-24). Notes: [docs/releases/v2.2.0.md](docs/releases/v2.2.0.md)
- [x] **T-25 Developer's WhatsApp number corrected** (confirmed by Morfi, live in `1feafcf`). `public/site/home.js`

## 4. Who it is for
| Person | Needs | Main path |
| :--- | :--- | :--- |
| New student | The right groups fast, no account | Home → Subjects → WhatsApp |
| Student before exams | A lecture file, or slides from it | Lectures → folder → file; Slides → upload → download |
| Morfi | To change content and know about problems | Dashboard → section → save; site health |

| Must | Should | Could | Not planned |
| :--- | :--- | :--- | :--- |
| Groups, lecture library, dashboard, sync | Slides, inbox, reports, copies | Offline pages, own fonts | Paid services, SMS sign-in, taking Google passwords |

| What students use today | Good at | What this site adds |
| :--- | :--- | :--- |
| WhatsApp and Telegram groups | Fast news | Files that stay findable, one list of the groups |
| A shared Drive folder | Storage | Search, file types, Arabic names |
| Link pages | A quick list | Search, accounts, slides |
| University portal | Official records | Student material and groups |
