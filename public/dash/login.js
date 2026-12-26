import {
  app,
  brand,
  esc,
  readOpen,
  readReset,
  req,
  resetToken,
  setKind,
  setResetToken,
  toast,
} from '/dash/core.js';
import { dashboard } from '/dash/shell.js';

// The link can also land on a tab that already shows the dashboard, where only the hash changes.
addEventListener('hashchange', () => {
  const token = readReset();
  if (token) {
    setResetToken(token);
    resetPage();
    return;
  }
  const section = readOpen();
  if (section) {
    setKind(section);
    check();
  }
});
async function check() {
  if (resetToken) return resetPage();
  try {
    const s = await req('/api/admin/session');
    if (s.authenticated) dashboard();
    else login();
  } catch {
    login();
  }
}
function login(error = '') {
  app.innerHTML = `<main class="login-box">${brand}<div><span class="section-index">DEVELOPER ACCESS</span><h1>تسجيل دخول المطور</h1><p class="admin-muted">منطقة إدارة محتوى الموقع</p></div><form id="login"><label>كلمة المرور<input type="password" name="password" required autofocus autocomplete="current-password"></label><p class="login-error" role="alert">${esc(error)}</p><button class="button primary">دخول</button></form><button type="button" class="login-forgot" id="forgot">نسيت كلمة المرور؟</button><p class="login-sent" id="forgot-out" role="status"></p></main>`;
  document.querySelector('#forgot').onclick = async (e) => {
    const out = document.querySelector('#forgot-out');
    e.currentTarget.disabled = true;
    out.textContent = 'بنبعت…';
    try {
      const r = await req('/api/admin/reset-request', { method: 'POST' });
      out.textContent = `بعتنا رابط لإيميلك ${r.to}. افتحه خلال 30 دقيقة واختار كلمة مرور جديدة.`;
      out.classList.add('ok');
    } catch (err) {
      out.textContent =
        err.code === 'mail-off'
          ? 'إيميل الموقع مش متوصل، فمش هنعرف نبعت الرابط.'
          : err.status === 429
            ? 'بعتنا روابط كتير. استنى ساعة وجرّب تاني.'
            : err.message;
      e.currentTarget.disabled = false;
    }
  };
  document.querySelector('#login').onsubmit = async (e) => {
    e.preventDefault();
    const button = e.currentTarget.querySelector('button');
    button.disabled = true;
    try {
      await req('/api/admin/login', {
        method: 'POST',
        body: JSON.stringify({
          password: new FormData(e.currentTarget).get('password'),
        }),
      });
      dashboard();
    } catch (err) {
      login(err.message === 'Incorrect password' ? 'كلمة المرور غير صحيحة.' : err.message);
    }
  };
}
// Change the dashboard password: the current one, then the new one twice. Every other device is signed out.
const passField = (name, label, auto) =>
  `<label>${label}<span class="pass-field"><input type="password" name="${name}" required autocomplete="${auto}" dir="ltr" maxlength="200"><button type="button" class="pass-eye" aria-label="إظهار كلمة المرور" aria-pressed="false"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12Z"/><circle cx="12" cy="12" r="3"/></svg></button></span></label>`;
const passRules = `<ul class="pass-rules" aria-live="polite"><li data-rule="len">10 حروف أو أكتر</li><li data-rule="mix">فيها حروف وأرقام</li><li data-rule="match">الجديدة متكررة صح</li></ul>`;
const passWords = {
  'wrong-current': 'كلمة المرور الحالية غلط.',
  weak: 'الجديدة لازم 10 حروف أو أكتر، فيها حروف وأرقام.',
  same: 'الجديدة هي هي الحالية. اختار واحدة تانية.',
  'bad-link': 'الرابط ده اتستخدم قبل كده أو خلص وقته. اطلب رابط جديد من صفحة الدخول.',
};
// Wire the eye buttons and the live rule chips; returns a function that re-checks the form.
function wirePassForm(root, form, save, needsCurrent) {
  root.querySelectorAll('.pass-eye').forEach(
    (eye) =>
      (eye.onclick = () => {
        const input = eye.previousElementSibling,
          show = input.type === 'password';
        input.type = show ? 'text' : 'password';
        eye.setAttribute('aria-pressed', String(show));
        eye.setAttribute('aria-label', show ? 'إخفاء كلمة المرور' : 'إظهار كلمة المرور');
      }),
  );
  const rules = () => {
    const next = form.next.value;
    const ok = {
      len: next.length >= 10,
      mix: /\p{L}/u.test(next) && /\p{N}/u.test(next),
      match: next.length > 0 && next === form.again.value,
    };
    for (const [rule, pass] of Object.entries(ok))
      root.querySelector(`[data-rule="${rule}"]`).classList.toggle('ok', pass);
    save.disabled = !(ok.len && ok.mix && ok.match && (!needsCurrent || form.current.value));
  };
  return rules;
}
// Opened from the reset email: choose a new password, then go straight into the dashboard.
function resetPage() {
  app.innerHTML = `<main class="login-box">${brand}<div><span class="section-index">DEVELOPER ACCESS</span><h1>كلمة مرور جديدة</h1><p class="admin-muted">اختار كلمة مرور جديدة للداشبورد. أي جهاز تاني داخل هيخرج.</p></div><form id="reset-form" class="admin-form" novalidate>${passField('next', 'كلمة المرور الجديدة', 'new-password')}${passRules}${passField('again', 'اكتب الجديدة تاني', 'new-password')}<p class="login-error" role="alert" id="reset-error"></p><button class="button primary" id="reset-save" disabled>احفظ وادخل</button></form><button type="button" class="login-forgot" id="back-login">رجوع لصفحة الدخول</button></main>`;
  const form = document.querySelector('#reset-form'),
    save = document.querySelector('#reset-save'),
    error = document.querySelector('#reset-error'),
    rules = wirePassForm(app, form, save, false);
  form.oninput = () => {
    error.textContent = '';
    rules();
  };
  document.querySelector('#back-login').onclick = () => {
    setResetToken(null);
    login();
  };
  form.onsubmit = async (e) => {
    e.preventDefault();
    save.disabled = true;
    save.textContent = 'بنحفظ…';
    try {
      await req('/api/admin/reset', {
        method: 'POST',
        body: JSON.stringify({ token: resetToken, next: form.next.value }),
      });
      setResetToken(null);
      dashboard();
      toast('اتغيرت كلمة المرور، وإنت داخل دلوقتي.');
    } catch (err) {
      error.textContent =
        passWords[err.code] || (err.status === 429 ? 'محاولات كتير. استنى ربع ساعة وجرّب تاني.' : err.message);
      save.textContent = 'احفظ وادخل';
      rules();
    }
  };
  form.next.focus();
}
function passwordDialog() {
  document.querySelector('#password-dialog')?.remove();
  const field = (name, label, auto) =>
    `<label>${label}<span class="pass-field"><input type="password" name="${name}" required autocomplete="${auto}" dir="ltr" maxlength="200"><button type="button" class="pass-eye" aria-label="إظهار كلمة المرور" aria-pressed="false"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12Z"/><circle cx="12" cy="12" r="3"/></svg></button></span></label>`;
  document.body.insertAdjacentHTML(
    'beforeend',
    `<dialog class="admin-dialog" id="password-dialog" aria-labelledby="password-title"><form method="dialog" class="admin-form" id="password-form" novalidate><h2 id="password-title">تغيير كلمة المرور</h2><p class="admin-muted">بعد التغيير، أي جهاز تاني داخل على الداشبورد هيخرج، والجهاز ده هيفضل داخل.</p>${field('current', 'كلمة المرور الحالية', 'current-password')}${field('next', 'كلمة المرور الجديدة', 'new-password')}<ul class="pass-rules" aria-live="polite"><li data-rule="len">10 حروف أو أكتر</li><li data-rule="mix">فيها حروف وأرقام</li><li data-rule="match">الجديدة متكررة صح</li></ul>${field('again', 'اكتب الجديدة تاني', 'new-password')}<p class="login-error" role="alert" id="password-error"></p><div class="admin-form-actions"><button class="button primary" value="save" id="password-save" disabled>غيّر كلمة المرور</button><button class="button ghost" type="button" id="password-cancel">إلغاء</button></div></form></dialog>`,
  );
  const dialog = document.querySelector('#password-dialog'),
    form = dialog.querySelector('form'),
    error = dialog.querySelector('#password-error'),
    save = dialog.querySelector('#password-save');
  const rules = () => {
    const next = form.next.value;
    const ok = {
      len: next.length >= 10,
      mix: /\p{L}/u.test(next) && /\p{N}/u.test(next),
      match: next.length > 0 && next === form.again.value,
    };
    for (const [rule, pass] of Object.entries(ok))
      dialog.querySelector(`[data-rule="${rule}"]`).classList.toggle('ok', pass);
    save.disabled = !(ok.len && ok.mix && ok.match && form.current.value);
  };
  form.oninput = () => {
    error.textContent = '';
    rules();
  };
  dialog.querySelectorAll('.pass-eye').forEach(
    (eye) =>
      (eye.onclick = () => {
        const input = eye.previousElementSibling,
          show = input.type === 'password';
        input.type = show ? 'text' : 'password';
        eye.setAttribute('aria-pressed', String(show));
        eye.setAttribute('aria-label', show ? 'إخفاء كلمة المرور' : 'إظهار كلمة المرور');
      }),
  );
  dialog.querySelector('#password-cancel').onclick = () => dialog.close();
  dialog.onclose = () => dialog.remove();
  form.onsubmit = async (e) => {
    e.preventDefault();
    save.disabled = true;
    save.textContent = 'بنغيّر…';
    try {
      await req('/api/admin/password', {
        method: 'POST',
        body: JSON.stringify({ current: form.current.value, next: form.next.value }),
      });
      dialog.close();
      toast('اتغيرت كلمة المرور. الأجهزة التانية خرجت.');
    } catch (err) {
      const words = {
        'wrong-current': 'كلمة المرور الحالية غلط.',
        weak: 'الجديدة لازم 10 حروف أو أكتر، فيها حروف وأرقام.',
        same: 'الجديدة هي هي الحالية. اختار واحدة تانية.',
      };
      error.textContent =
        words[err.code] || (err.status === 429 ? 'محاولات كتير. استنى ربع ساعة وجرّب تاني.' : err.message);
      save.textContent = 'غيّر كلمة المرور';
      rules();
      if (err.code === 'wrong-current') form.current.select();
    }
  };
  dialog.showModal();
  form.current.focus();
}

export { check, login, passwordDialog };
