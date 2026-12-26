import { api, consentInner, ctx, saveConsent, setCtx, setStatus } from '/squeeze/core.js';

// ---------- The one-time question after signing in or signing up ----------
let askedThisVisit = false;
export async function askConsentOnce(context) {
  setCtx(context);
  if (askedThisVisit || document.querySelector('.slides-dialog') || location.pathname === '/slides') return;
  askedThisVisit = true;
  let s;
  try {
    s = await api('/status');
  } catch {
    askedThisVisit = false; // the free host was asleep or the session is not ready yet: the next page tries again
    return;
  }
  setStatus(s);
  if (s.consent && s.consent.version >= s.consentVersion) return;
  if (!s.available && !s.message) return;
  const dialog = document.createElement('dialog');
  dialog.className = 'slides-dialog';
  dialog.innerHTML = `<div class="slides-dialog-art">${ctx.pressArt}</div>${consentInner()}`;
  document.body.append(dialog);
  dialog.addEventListener('cancel', (e) => e.preventDefault());
  dialog.querySelectorAll('[data-consent]').forEach((b) => {
    b.onclick = async () => {
      dialog.querySelectorAll('button').forEach((x) => (x.disabled = true));
      try {
        await saveConsent(b.dataset.consent);
      } catch {}
      dialog.close();
      dialog.remove();
      if (b.dataset.consent === 'yes') ctx.navigate('/slides');
    };
  });
  dialog.showModal();
}
