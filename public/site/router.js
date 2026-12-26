import { openLibrary } from '/site/data.js';
import { dhikrStrip, startDhikrRotation } from '/adhkar.js';
import { startMotion } from '/motion.js';
import { moleculeField, observe } from '/site/effects.js';
import {
  developer,
  fillHypeModels,
  home,
  lecturesPromo,
  notFound,
  slidesContext,
  slidesPage,
} from '/site/home.js';
import { collection, wireFilters, wireLectureFilters } from '/site/library.js';
import { profilePage, wireProfile } from '/site/profile.js';
import { applyTheme, getProfile, toggleTheme } from '/site/session.js';
import { banner, footer, header, slidesRibbon, slidesWord, wireInbox } from '/site/shell.js';
import { app, lang, setLang, setThemeOverride, t, themeOverride } from '/site/state.js';
import { icon, reduceMotion } from '/site/ui.js';

const paths = ['/', '/subjects', '/lectures', '/slides', '/advising', '/official', '/developer', '/profile'];
// Swap pages through the View Transitions API where supported, then move focus to the new heading
// so keyboard and screen-reader users land on the page they just opened.
let current; // the running page change
function transition(update) {
  const done = () => {
    window.scrollTo({ top: 0 });
    document.querySelector('#page h1')?.focus({ preventScroll: true });
  };
  if (!document.startViewTransition || reduceMotion() || document.visibilityState !== 'visible') {
    update();
    done();
    return;
  }
  // The bar is named only while a page changes: a permanent name would cut its glass off from the page behind it.
  const root = document.documentElement;
  root.classList.add('changing-page');
  const viewTransition = document.startViewTransition(update);
  // A quick second click skips the running transition; that rejection is expected, not an error.
  current = viewTransition;
  viewTransition.ready.catch(() => {});
  viewTransition.finished.finally(() => {
    if (current === viewTransition) root.classList.remove('changing-page');
    done();
  });
}
function navigate(p) {
  if (!paths.includes(p)) p = '/';
  // An open lecture folder lives in the query string, so the same path with one still goes back to the top level.
  if (p === currentPath() && !location.search) {
    window.scrollTo({ top: 0, behavior: reduceMotion() ? 'auto' : 'smooth' });
    return;
  }
  history.pushState({}, '', p);
  transition(render);
}
window.addEventListener('popstate', () => transition(render));
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => {
  if (!themeOverride) render();
});
window.addEventListener('storage', (event) => {
  if (event.key !== 'cs-theme') return;
  setThemeOverride(['light', 'dark'].includes(event.newValue) ? event.newValue : '');
  applyTheme();
  render();
});
const currentPath = () => (location.pathname.length > 1 ? location.pathname.replace(/\/+$/, '') : '/');
function shell(content) {
  return `<div class="shell">${header()}<div class="dhikr-wrap">${dhikrStrip()}</div><div class="content">${slidesRibbon()}${banner()}<div id="page" class="page-transition" tabindex="-1">${content}</div></div>${footer()}</div>`;
}
function render() {
  startDhikrRotation();
  document.documentElement.lang = lang;
  document.documentElement.dir = lang === 'ar' ? 'rtl' : 'ltr';
  applyTheme();
  const p = currentPath();
  if (p === '/admin') return;
  const content =
    p === '/'
      ? home()
      : p === '/subjects'
        ? collection('subjects', t('subjectsTitle'), t('subjectsDesc'))
        : p === '/lectures'
          ? collection('lectures', t('filesTitle'), t('lecturesDesc'), true)
          : p === '/slides'
            ? slidesPage()
            : p === '/advising'
              ? collection('advising', t('advisingTitle'), t('advisory'))
              : p === '/official'
                ? collection('official', t('officialTitle'), t('officialDesc'))
                : p === '/developer'
                  ? developer()
                  : p === '/profile'
                    ? profilePage()
                    : notFound();
  const titles = {
    '/': '',
    '/subjects': t('subjectsTitle'),
    '/lectures': t('filesTitle'),
    '/slides': slidesWord(),
    '/advising': t('advisingTitle'),
    '/official': t('officialTitle'),
    '/developer': t('developer'),
    '/profile': t('profile'),
  };
  const pageTitle = p in titles ? titles[p] : t('pageMissing');
  document.title = `${pageTitle ? `${pageTitle} · ` : ''}Capital Science — ${lang === 'ar' ? 'كلية العلوم' : 'Faculty of Science'}`;
  // Shared links and search engines see the address of the page that is open, without folders or sign-in codes.
  document.querySelector('link[rel=\"canonical\"]')?.setAttribute('href', location.origin + p);
  const skip = document.querySelector('.skip-to-content');
  if (skip) skip.textContent = lang === 'ar' ? 'تخطي إلى المحتوى' : 'Skip to content';
  // The menu backdrop lives on <body>, which render() does not rebuild; clear it on every page change.
  document.body.classList.remove('menu-open');
  app.innerHTML = shell(content);
  startMotion();
  if (p === '/slides') import('/slides.js').then((m) => m.mountSlides(slidesContext()));
  // The one-time question for students who have not answered it yet, right after signing up or on their next visit.
  else if (getProfile()) import('/slides.js').then((m) => m.askConsentOnce(slidesContext()));
  if (p === '/') {
    fillHypeModels();
    const block = document.querySelector('.squeeze');
    if (block)
      new IntersectionObserver(
        (entries, seen) => {
          if (entries[0].isIntersecting) {
            block.classList.add('is-in');
            seen.disconnect();
          }
        },
        { threshold: 0.18 },
      ).observe(block);
  }
  if (p === '/lectures') openLibrary();
  if (p === '/lectures')
    document.querySelector('#page main')?.firstElementChild?.insertAdjacentHTML('afterend', lecturesPromo());
  const ribbonClose = document.querySelector('#sq-ribbon-close');
  if (ribbonClose)
    ribbonClose.onclick = () => {
      try {
        localStorage.setItem('cs-sq-ribbon', '1');
      } catch {}
      document.querySelector('#sq-ribbon')?.remove();
    };
  moleculeField();
  document.querySelectorAll('[data-route]').forEach((a) =>
    a.addEventListener('click', (e) => {
      if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
      e.preventDefault();
      navigate(a.dataset.route);
    }),
  );
  document.querySelector('#lang').onclick = () => {
    setLang(lang === 'ar' ? 'en' : 'ar');
    localStorage.setItem('cs-lang', lang);
    transition(render);
  };
  document.querySelector('#theme').onclick = () => {
    toggleTheme();
    render();
    document.querySelector('#theme')?.focus();
  };
  const menuButton = document.querySelector('#mobile-menu'),
    nav = document.querySelector('.nav');
  const setMenu = (open) => {
    nav.classList.toggle('nav-open', open);
    document.body.classList.toggle('menu-open', open);
    menuButton.setAttribute('aria-expanded', String(open));
    menuButton.setAttribute('aria-label', open ? t('closeMenu') : t('menu'));
    menuButton.innerHTML = icon(open ? 'close' : 'menu');
  };
  menuButton.onclick = (e) => {
    e.stopPropagation();
    setMenu(!nav.classList.contains('nav-open'));
  };
  // A tap anywhere outside the open menu closes it.
  document.onclick = (e) => {
    if (nav.classList.contains('nav-open') && !nav.contains(e.target)) setMenu(false);
  };
  nav.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      setMenu(false);
      menuButton.focus();
    }
  });
  wireInbox();
  if (p === '/profile') wireProfile();
  else if (p === '/lectures') wireLectureFilters();
  else wireFilters();
  observe();
}

export { currentPath, navigate, paths, render, shell };
