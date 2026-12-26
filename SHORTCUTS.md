# Where things are (`SHORTCUTS.md`)

Line numbers are from 2026-12-26. A test fails when a file or symbol listed here no longer exists.

| Feature | File | Symbols |
| :--- | :--- | :--- |
| Page list, titles, sitemap | [server/pages.js](server/pages.js) | `pages` (#L4), `pageHtml` (#L44) |
| Request entry and API order | [server.js](server.js) | `routeGroups` (#L27), `startDeadline` (#L43), `handleRequest` (#L122) |
| Rate limits, headers, body limits | [server/core.js](server/core.js) | `visitorAllowed` (#L128), `securityHeaders` (#L57), `body` (#L95) |
| Public API | [server/public-api.js](server/public-api.js) | `publicRoutes` (#L23) |
| Student API | [server/student-api.js](server/student-api.js) | `studentRoutes` (#L20) |
| Dashboard sign-in and password | [server/admin-auth.js](server/admin-auth.js) | `adminAuthRoutes` (#L94) |
| Dashboard content API | [server/admin-api.js](server/admin-api.js) | `adminRoutes` (#L13) |
| Content, daily copies, restore | [server/content.js](server/content.js) | `readDB` (#L11), `saveDB` (#L71), `listCopies` (#L42) |
| Reports and errors | [server/reports.js](server/reports.js) | `reportRoutes` (#L23), `maskPrivate` (#L15) |
| Site data shape | [server/site-payload.js](server/site-payload.js) | `sitePayload` (#L8), `siteSnapshots` (#L37) |
| Drive sync API | [server/sync.js](server/sync.js) | `syncRoutes` (#L280), `autoSync` (#L254) |
| Drive crawler | [scripts/update-drive-catalog.py](scripts/update-drive-catalog.py) | `YEAR_ROOTS` (#L44) |
| Emails | [mail.js](mail.js) | `sendSlidesReady` (#L463) |
| Slides agent: queue | [server/slides/queue.js](server/slides/queue.js) | `runSlideQueue` (#L90), `generateDeck` (#L42) |
| Slides agent: prompt | [server/slides/prompt.js](server/slides/prompt.js) | `slidePrompt` (#L96), `sanitizeDeck` (#L150) |
| Slides agent: providers | [server/slides/core.js](server/slides/core.js) | `PROVIDERS` (#L62), `FAMILIES` (#L95) |
| Page start | [public/app.js](public/app.js) | `newcomer` (#L8) |
| Drawing and links | [public/site/router.js](public/site/router.js) | `render` (#L71), `navigate` (#L47) |
| Site data in the browser | [public/site/data.js](public/site/data.js) | `applySite` (#L24), `firstSite` (#L42), `loadLibrary` (#L88) |
| Header, footer, inbox | [public/site/shell.js](public/site/shell.js) | `footer` (#L190), `header` (#L177) |
| Home and developer page | [public/site/home.js](public/site/home.js) | `home` (#L28), `developer` (#L111) |
| Groups and lectures | [public/site/library.js](public/site/library.js) | `collection` (#L19), `lectureLibrary` (#L55), `driveHierarchy` (#L107) |
| Sign-up steps | [public/site/onboarding.js](public/site/onboarding.js) | `onboarding` (#L203) |
| Profile | [public/site/profile.js](public/site/profile.js) | `wireProfile` (#L206) |
| Report dialog, offline notice | [public/site/report.js](public/site/report.js) | `openReport` (#L35), `reportError` (#L110) |
| Words in both languages | [public/site/i18n.js](public/site/i18n.js) | `statGroups` (#L268) |
| Firebase in the browser | [public/firebase-auth.js](public/firebase-auth.js) | `signInEmail` (#L189), `signInGoogle` (#L205) |
| Dashboard frame | [public/dash/shell.js](public/dash/shell.js) | `sidebar` (#L25) |
| Dashboard: site health | [public/dash/health.js](public/dash/health.js) | `healthDashboard` (#L26) |
| Slides page | [public/squeeze/page.js](public/squeeze/page.js) | `mountSlides` (#L42) |
| Slide drawing | [public/slides-draw.js](public/slides-draw.js) | `drawSlide` (#L420) |
| Colours and spacing | [styles/01-base.css](styles/01-base.css) | `--primary` (#L19) |
| Liquid glass: which devices get it | [public/glass.js](public/glass.js) | `refreshGlass` (#L83), `lensMap` (#L17) |
| Liquid glass: how it moves | [public/glass-motion.js](public/glass-motion.js) | `moveGlass` (#L254), `pullShape` (#L46), `dragMove` (#L149) |
| Liquid glass: the material | [styles/17-glass.css](styles/17-glass.css) | `--glass-solid` (#L9), `--glass-blur` (#L10) |
| Build | [build.js](build.js) | `bundled` (#L15) |
| Security headers | [vercel.json](vercel.json) | `Content-Security-Policy` (#L74) |
| Server tests | [tests/server.test.js](tests/server.test.js) | `password` (#L7) |
| Browser tests | [tests/e2e/site.e2e.mjs](tests/e2e/site.e2e.mjs) | `routes` (#L57) |
| Release check | [scripts/verify-release.mjs](scripts/verify-release.mjs) | `secret` (#L44) |
