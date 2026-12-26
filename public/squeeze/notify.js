import { L, api, status } from '/squeeze/core.js';
import { fail } from '/squeeze/files.js';
import { say } from '/squeeze/page.js';

// Nothing is on until the student turns it on, and each one can be turned off again here.
function notifyPanel() {
  const n = status.notify || {};
  const pushOk = 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
  const row = (name, label, on, off) =>
    off
      ? ''
      : `<label class="slides-lang"><input type="checkbox" name="${name}" ${on ? 'checked' : ''}><span>${label}</span></label>`;
  return `<fieldset class="slides-langs notify-row"><legend>${L('بلّغني لما تخلص', 'Tell me when it is done')}</legend>${row('bell', L('في الجرس', 'In the bell'), n.bell)}${row('email', L('على الإيميل', 'By email'), n.email, !status.hasEmail)}${row('push', L('إشعار على الجهاز', 'Device notification'), n.push, !pushOk)}</fieldset>`;
}
const b64ToBytes = (text) =>
  Uint8Array.from(
    atob(
      text
        .replace(/-/g, '+')
        .replace(/_/g, '/')
        .padEnd(Math.ceil(text.length / 4) * 4, '='),
    ),
    (c) => c.charCodeAt(0),
  );
async function deviceEndpoint(subscribe) {
  const registration = await navigator.serviceWorker.register('/sw.js');
  await navigator.serviceWorker.ready;
  let sub = await registration.pushManager.getSubscription();
  if (subscribe && !sub) {
    if ((await Notification.requestPermission()) !== 'granted') throw fail('nopush');
    sub = await registration.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: b64ToBytes(status.pushKey),
    });
  }
  const endpoint = sub?.endpoint;
  if (!subscribe && sub) await sub.unsubscribe();
  return endpoint;
}
function wireNotify(form) {
  const row = form.querySelector('.notify-row');
  row.querySelectorAll('input').forEach((input) => {
    input.onchange = async () => {
      const pick = (name) => Boolean(row.querySelector(`input[name=${name}]`)?.checked);
      const choices = { bell: pick('bell'), email: pick('email'), push: pick('push') };
      try {
        const endpoint = input.name === 'push' ? await deviceEndpoint(input.checked) : undefined;
        status.notify = (
          await api('/notify', { method: 'POST', body: { ...choices, ...(endpoint ? { endpoint } : {}) } })
        ).slidesNotify;
      } catch (error) {
        input.checked = !input.checked;
        say(
          error.code === 'nopush'
            ? L(
                'المتصفح مقفول عليه الإشعارات. افتحها من إعدادات المتصفح.',
                'Notifications are blocked in this browser. Allow them in its settings.',
              )
            : L('مقدرناش نحفظ الاختيار. جرّب تاني.', 'The choice could not be saved. Try again.'),
          true,
        );
      }
    };
  });
}

export { notifyPanel, wireNotify };
