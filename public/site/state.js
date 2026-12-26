import { dict } from '/site/i18n.js';

const app = document.querySelector('#app');
let lang = localStorage.getItem('cs-lang') === 'en' ? 'en' : 'ar';
// No stored value means "follow the system"; a stored value is an explicit override.
let themeOverride = ['light', 'dark'].includes(localStorage.getItem('cs-theme'))
  ? localStorage.getItem('cs-theme')
  : '';
let db = { subjects: [], lectures: [], advising: [], official: [], contacts: [] };
// True when neither the API nor the saved copies could be read, so pages say so instead of looking empty.
let loadFailed = false;
let firebaseEnabled = false;
// SMS sign-in needs Firebase's paid plan, so it stays hidden unless the server enables it.
let phoneAuthEnabled = false;
const t = (k) => dict[lang][k] || k;
const L2 = (ar, en) => (lang === 'ar' ? ar : en);
export function setThemeOverride(value) {
  themeOverride = value;
}
export function setLang(value) {
  lang = value;
}
export function setPhoneAuthEnabled(value) {
  phoneAuthEnabled = value;
}
export function setLoadFailed(value) {
  loadFailed = value;
}
export function setFirebaseEnabled(value) {
  firebaseEnabled = value;
}
export function setDb(value) {
  db = value;
}

export { L2, app, db, firebaseEnabled, lang, loadFailed, phoneAuthEnabled, t, themeOverride };
