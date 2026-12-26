import '/site/report.js';
import { cachedSite, firstSite, pollLive, refreshSiteData } from '/site/data.js';
import { render } from '/site/router.js';
import { importMovedData, resetOldProfileSession, verifyProfilePersistence } from '/site/session.js';

(async () => {
  // New visitors get the welcome screen, so it loads alongside the page instead of after it.
  const newcomer = !localStorage.getItem('cs-profile') && !sessionStorage.getItem('cs-guest'),
    welcome = newcomer && import('/site/onboarding.js');
  importMovedData();
  // The page never waits for this: signing an old session out needs the API.
  const session = resetOldProfileSession();
  if (!cachedSite()) await firstSite();
  render();
  session.then(verifyProfilePersistence);
  (welcome || import('/site/onboarding.js')).then((m) => m.onboarding());
  // The page is drawn from a saved or published copy; fetch fresh data and redraw only if it changed.
  refreshSiteData();
  pollLive();
})();
