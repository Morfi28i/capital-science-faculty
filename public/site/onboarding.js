import { confetti, moleculeField } from '/site/effects.js';
import { atom } from '/site/home.js';
import { passwordProblem, passwordRules } from '/site/passwords.js';
import { fileAsDataUrl, wireAvatarPicker } from '/site/profile.js';
import { render } from '/site/router.js';
import { getProfile, saveProfile } from '/site/session.js';

import { firebaseEnabled, lang, phoneAuthEnabled, t } from '/site/state.js';
import { attr, avatarForGender, avatarGallery, brand, esc, icon, reduceMotion, showToast } from '/site/ui.js';

// ---------- Sign-in screen extras ----------
// The sign-up stages shown in the stepper: icon, Arabic and English name.
// The site's email is still new to Gmail, so the first one can land in Spam. Telling people where to look
// (and to press "Not spam") gets them in, and every press teaches Gmail to trust the sender.
const spamTip = (L) =>
  `<div class="spam-tip">${icon('mail')}<p><b>${L('الإيميل مجاش؟', 'No email yet?')}</b> ${L('بص في <b>Spam</b> أو <b>الرسائل غير المرغوب فيها</b>، ولو لقيته هناك دوس <b>"Not spam"</b> عشان اللي بعده يوصل الوارد على طول.', 'Check your <b>Spam</b> folder. If it is there, press <b>"Not spam"</b> so the next one lands in your inbox.')}</p></div>`;
const obStages = [
  ['compass', 'الطريقة', 'Method'],
  ['mail', 'التحقق', 'Verify'],
  ['shield', 'كلمة المرور', 'Password'],
  ['user', 'بياناتك', 'Details'],
  ['spark', 'صورتك', 'Photo'],
];
function obStageOf(step) {
  if (step.querySelector('.signup-success')) return obStages.length + 1;
  if (step.querySelector('#photo-form')) return 5;
  if (step.querySelector('#details-form')) return 4;
  if (step.querySelector('#password-form')) return 3;
  if (step.querySelector('#email-form, #phone-form, #resend-link, #email-link-form, #login-form')) return 2;
  if (step.querySelector('.auth-choice-grid')) return 1;
  return 0;
}
// Science facts on the green panel: a fresh order every session, unseen ones first, a new one every minute.
const FACT_MS = 60_000;
async function rotateFacts(ov) {
  const el = ov.querySelector('#fact'),
    card = el?.closest('.onboard-facts');
  if (!el) return;
  let facts, factCategories;
  try {
    ({ facts, factCategories } = await import('/facts.js'));
  } catch {
    card.hidden = true;
    return;
  }
  let seen = [];
  try {
    seen = JSON.parse(localStorage.getItem('cs-facts-seen') || '[]');
  } catch {}
  const shuffle = (list) => {
    for (let i = list.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [list[i], list[j]] = [list[j], list[i]];
    }
    return list;
  };
  const all = facts.map((_, i) => i),
    unseen = shuffle(all.filter((i) => !seen.includes(i)));
  // Once every fact has been shown, start a new shuffled round.
  let queue = unseen.length ? unseen : shuffle(all);
  if (!unseen.length) seen = [];
  const cat = ov.querySelector('#fact-cat');
  let timer;
  const show = () => {
    if (!queue.length) {
      queue = shuffle(all.filter((i) => i !== seen.at(-1)));
      seen = [];
    }
    const i = queue.shift(),
      [kind, ar, en] = facts[i],
      ix = lang === 'ar' ? 0 : 1;
    el.classList.remove('in');
    card.classList.remove('ticking');
    void el.offsetWidth;
    el.textContent = lang === 'ar' ? ar : en;
    cat.textContent = factCategories[kind][ix];
    card.dataset.kind = kind;
    el.classList.add('in');
    card.classList.add('ticking');
    seen.push(i);
    try {
      localStorage.setItem('cs-facts-seen', JSON.stringify(seen));
    } catch {}
    clearTimeout(timer);
    timer = setTimeout(() => ov.isConnected && show(), FACT_MS);
  };
  card.style.setProperty('--fact-ms', `${FACT_MS}ms`);
  ov.querySelector('#fact-next').onclick = show;
  show();
}
// Run on every step: the title arrives word by word, a password field gets a strength meter, the
// "check your email" step gets a flying letter, and the success step throws confetti.
function decorateStep(step) {
  // The stepper shows the real stage of the current screen, so reopening from an email link or going
  // back never makes it jump.
  const ov = step.closest('.onboarding');
  if (ov) {
    const stage = obStageOf(step);
    ov.dataset.stage = stage;
    ov.style.setProperty('--progress', stage / obStages.length);
    ov.querySelectorAll('.ob-stepper li').forEach((li, i) => {
      li.classList.toggle('done', i + 1 < stage);
      li.classList.toggle('current', i + 1 === stage);
      li.toggleAttribute('aria-current', i + 1 === stage);
    });
  }
  // Fields: an example email types itself into an empty email box, and every keystroke makes the
  // field glow for a moment.
  const emailBox = step.querySelector('input[type="email"]:not([readonly])');
  if (emailBox && !emailBox.dataset.typing && !reduceMotion()) {
    emailBox.dataset.typing = '1';
    const samples = ['ahmed.mohamed@gmail.com', 'sara.science@outlook.com', 'student2026@yahoo.com'],
      original = emailBox.placeholder;
    let n = 0,
      k = 0;
    const timer = setInterval(() => {
      if (!emailBox.isConnected) return clearInterval(timer);
      if (emailBox.value || document.activeElement === emailBox) return (emailBox.placeholder = original);
      const word = samples[n % samples.length];
      k = k > word.length + 12 ? 0 : k + 1;
      if (!k) n++;
      emailBox.placeholder = word.slice(0, Math.min(k, word.length)) + (k <= word.length ? '|' : '');
    }, 110);
  }
  step.querySelectorAll('input:not([type="hidden"]), textarea').forEach((field) => {
    if (field.dataset.glow) return;
    field.dataset.glow = '1';
    field.addEventListener('input', () => {
      field.classList.remove('keypulse');
      void field.offsetWidth;
      field.classList.add('keypulse');
    });
  });
  // A shown error shakes the step once.
  const error = step.querySelector('#form-error');
  if (error && !error.dataset.watch) {
    error.dataset.watch = '1';
    new MutationObserver(() => {
      if (!error.textContent.trim()) return;
      step.classList.remove('shake');
      void step.offsetWidth;
      step.classList.add('shake');
    }).observe(error, { childList: true, characterData: true, subtree: true });
  }
  const h1 = step.querySelector('h1');
  if (h1 && !h1.dataset.split) {
    h1.dataset.split = '1';
    let w = 0;
    for (const node of [...h1.childNodes]) {
      if (node.nodeType === Node.TEXT_NODE && node.textContent.trim()) {
        const frag = document.createDocumentFragment();
        node.textContent.split(/(\s+)/).forEach((part) => {
          if (!part.trim()) return frag.append(part);
          const span = document.createElement('span');
          span.className = 'word';
          span.style.setProperty('--w', w++);
          span.textContent = part;
          frag.append(span);
        });
        node.replaceWith(frag);
      } else if (node.nodeType === Node.ELEMENT_NODE && node.tagName !== 'BR') {
        node.classList.add('word');
        node.style.setProperty('--w', w++);
      }
    }
  }
  const password = step.querySelector('input[autocomplete="new-password"]');
  if (password && !step.querySelector('.strength')) {
    const meter = document.createElement('div');
    meter.className = 'strength';
    meter.setAttribute('aria-live', 'polite');
    meter.innerHTML = `<span><i></i><i></i><i></i><i></i></span><small></small><ul class="pw-rules">${passwordRules
      .map(([key, , [ar, en]]) => `<li data-rule="${key}">${lang === 'ar' ? ar : en}</li>`)
      .join('')}</ul>`;
    password.closest('label').after(meter);
    const words =
      lang === 'ar' ? ['ضعيفة', 'مقبولة', 'كويسة', 'قوية جدًا'] : ['Weak', 'Fair', 'Good', 'Very strong'];
    password.addEventListener('input', () => {
      const v = password.value,
        score = !v
          ? 0
          : 1 +
            (v.length >= 10) +
            (/[A-Z]/.test(v) && /[a-z]/.test(v)) +
            (/\d/.test(v) && /[^A-Za-z0-9]/.test(v));
      const email = step.closest('.onboarding')?.dataset.email || '';
      passwordRules.forEach(([key, ok]) =>
        meter.querySelector(`[data-rule="${key}"]`).classList.toggle('ok', ok(v, email)),
      );
      // A password that breaks a rule never shows as strong.
      const capped = passwordProblem(v, email) ? Math.min(score, 1) : score;
      meter.dataset.score = capped;
      meter.querySelector('small').textContent = capped ? words[capped - 1] : '';
    });
  }
  if (step.querySelector('#resend-link') && !step.querySelector('.mail-fly'))
    step.insertAdjacentHTML(
      'afterbegin',
      `<div class="mail-fly" aria-hidden="true">${icon('mail')}<i></i><i></i><i></i></div>`,
    );
  if (step.querySelector('.signup-success') && !reduceMotion()) confetti(step.closest('.onboarding'));
}
function onboarding(force = false, legacyProfile = null) {
  // An email sign-in link must always reopen the flow, even for a visitor who chose guest mode earlier.
  const signInLink = new URLSearchParams(location.search).get('mode') === 'signIn';
  if (!force && !signInLink && (getProfile() || sessionStorage.getItem('cs-guest'))) return;
  const ov = document.createElement('div');
  ov.className = 'onboarding';
  ov.setAttribute('role', 'dialog');
  ov.setAttribute('aria-modal', 'true');
  ov.setAttribute('aria-label', lang === 'ar' ? 'الدخول إلى Capital Science' : 'Join Capital Science');
  ov.innerHTML = `<div class="ob-bg" aria-hidden="true"><span class="ob-blob a"></span><span class="ob-blob b"></span><span class="ob-blob c"></span><span class="ob-grid"></span></div><div class="ob-shell"><div class="onboard-left">${brand()}<div class="stars" aria-hidden="true">${'<i></i>'.repeat(7)}</div><div class="onboard-decoration" aria-hidden="true">${atom('small')}<div class="helix">${Array.from({ length: 14 }, (_, i) => `<i style="--i:${i}"></i>`).join('')}</div><p>${lang === 'ar' ? 'كل يوم بداية<br>اكتشاف جديد' : 'Every day, a new<br>discovery begins'}</p></div><div class="onboard-facts" aria-live="polite"><div class="fact-top"><span class="fact-label">${icon('spark')} ${lang === 'ar' ? 'تعرف إن…' : 'Did you know…'}</span><span class="fact-cat" id="fact-cat"></span><button class="fact-next" id="fact-next" type="button" aria-label="${lang === 'ar' ? 'معلومة تانية' : 'Another fact'}">${icon('refresh')}</button></div><p class="fact" id="fact"></p><i class="fact-timer" aria-hidden="true"></i></div><span class="onboard-foot">A STUDENT COMMONS · EST 2026</span></div><div class="onboard-main"><header class="ob-head"><ol class="ob-stepper" aria-label="${lang === 'ar' ? 'خطوات التسجيل' : 'Sign-up steps'}">${obStages.map(([ic, ar, en], i) => `<li style="--i:${i}"><span class="ob-num">${icon(ic)}</span><b>${lang === 'ar' ? ar : en}</b></li>`).join('')}</ol><button class="onboard-close" id="skip" aria-label="${lang === 'ar' ? 'إغلاق' : 'Close'}">${icon('close')}</button></header><div class="onboard-progress" aria-hidden="true"><i></i></div><div class="bubbles" aria-hidden="true">${Array.from({ length: 14 }, (_, i) => `<i style="--x:${(i * 37) % 100}%;--s:${8 + ((i * 7) % 22)}px;--d:${9 + ((i * 5) % 9)}s;--o:${-(i * 1.3)}s"></i>`).join('')}</div><div class="onboard-step" id="step"><span class="section-index">A SPACE FOR YOUR NEXT CHAPTER</span><h1>${t('welcome')},<br><em>curious mind.</em></h1><p>${t('intro')}</p><button class="button primary" id="begin">${t('continue')} ${icon('arrow')}</button><button class="skip-link" id="guest">${t('skip')}</button></div></div></div>`;
  document.body.append(ov);
  moleculeField(ov.querySelector('.ob-bg'));
  rotateFacts(ov);
  const main = ov.querySelector('.onboard-main');
  main.addEventListener('pointermove', (e) => {
    const r = main.getBoundingClientRect();
    main.style.setProperty('--mx', `${e.clientX - r.left}px`);
    main.style.setProperty('--my', `${e.clientY - r.top}px`);
  });
  const step = ov.querySelector('#step'),
    L = (ar, en) => (lang === 'ar' ? ar : en),
    errNode = () => ov.querySelector('#form-error');
  let method = '',
    email = '',
    phoneConfirmation = null,
    authUser = null,
    profileDraft = null;
  const fadeTo = (html) =>
    new Promise((resolve) => {
      step.classList.add('step-leave');
      setTimeout(() => {
        step.innerHTML = html;
        // A quick Enter must never do a native submit (that reloads the page and puts the typed email in
        // the address bar).
        step
          .querySelectorAll('form')
          .forEach((form) => form.addEventListener('submit', (e) => e.preventDefault()));
        step.classList.remove('step-leave');
        decorateStep(step);
        step.classList.add('step-enter');
        requestAnimationFrame(() => step.classList.add('step-ready'));
        setTimeout(() => step.classList.remove('step-enter', 'step-ready'), 520);
        // The step's buttons are wired at once; waiting for the animation used to swallow a quick tap.
        resolve();
      }, 220);
    });
  decorateStep(step);
  const closeOverlay = () => {
    ov.classList.add('out');
    setTimeout(() => ov.remove(), 520);
  };
  const guest = () => {
    sessionStorage.setItem('cs-guest', '1');
    closeOverlay();
  };
  ov.querySelector('#skip').onclick = guest;
  ov.querySelector('#guest').onclick = guest;
  const showError = (message) => {
    const node = errNode();
    if (node) node.textContent = message;
  };
  const readableAuthError = (error) => {
    const messages = {
      'auth/invalid-credential': L(
        'البريد أو كلمة المرور غير صحيحين. راجع البيانات أو استخدم استعادة كلمة المرور.',
        'Email or password is incorrect. Check your details or reset your password.',
      ),
      'auth/wrong-password': L(
        'كلمة المرور غير صحيحة. راجعها أو استخدم استعادة كلمة المرور.',
        'That password is incorrect. Check it or reset your password.',
      ),
      'auth/user-not-found': L(
        'لا يوجد حساب بهذا البريد. ارجع واختر إنشاء حساب جديد.',
        'No account was found for this email. Go back and create an account.',
      ),
      'auth/email-not-verified': L(
        'الحساب يحتاج تأكيد البريد. أرسلنا رسالة تحقق جديدة؛ افتحها ثم سجّل الدخول. لو مش لاقيها بص في الـ Spam.',
        'Your email must be verified. We sent a new verification email; open it, then sign in. Not there? Check Spam.',
      ),
      'auth/too-many-requests': L(
        'محاولات كثيرة. انتظر قليلًا ثم حاول مرة أخرى.',
        'Too many attempts. Wait a little, then try again.',
      ),
      'auth/user-disabled': L(
        'هذا الحساب موقوف. تواصل مع إدارة الموقع.',
        'This account is disabled. Contact the site administrator.',
      ),
      'auth/network-request-failed': L(
        'تعذر الاتصال. تحقق من الإنترنت وحاول مجددًا.',
        'Could not connect. Check your internet and try again.',
      ),
      'auth/billing-not-enabled': L(
        'التسجيل برقم الهاتف مش متاح حاليًا. سجّل بالبريد الإلكتروني أو حساب Google.',
        'Phone sign-in is not available right now. Use your email or Google account.',
      ),
      'auth/operation-not-allowed': L(
        'تسجيل الدخول بالبريد وكلمة المرور غير مفعّل في Firebase.',
        'Email and password sign-in is disabled in Firebase.',
      ),
    };
    return (
      messages[error?.code] ||
      error?.message ||
      L(
        'تعذر تسجيل الدخول. راجع البريد وكلمة المرور أو أعد تعيينها.',
        'Could not sign in. Check your email and password or reset it.',
      )
    );
  };
  const showMethod = async () => {
    method = '';
    email = '';
    phoneConfirmation = null;
    authUser = null;
    await fadeTo(
      `<span class="section-index">${L('خطوة ١ · طريقة الدخول', 'STEP 1 · SIGN-IN METHOD')}</span><h1>${L('اختار طريقة التسجيل', 'Choose how to continue')}</h1><p>${phoneAuthEnabled ? L('اكتب بريدك أو رقمك، أو استخدم حساب Google. كل مرة هنطلب منك خطوة واحدة.', 'Use your email, phone number, or Google. We will guide you one step at a time.') : L('سجّل ببريدك الإلكتروني أو بحساب Google. كل مرة هنطلب منك خطوة واحدة.', 'Use your email or Google account. We will guide you one step at a time.')}</p><p class="form-error" aria-live="polite">${firebaseEnabled ? '' : t('firebaseNotice')}</p><div class="auth-choice-grid"><button class="auth-choice" data-method="email" ${firebaseEnabled ? '' : 'disabled'}><span>${icon('mail')}</span><b>${L('البريد الإلكتروني', 'Email')}</b><small>${L('رابط تأكيد آمن من Firebase', 'Secure Firebase verification link')}</small></button>${phoneAuthEnabled ? `<button class="auth-choice" data-method="phone" ${firebaseEnabled ? '' : 'disabled'}><span>${icon('phone')}</span><b>${L('رقم الهاتف', 'Phone number')}</b><small>${L('تحقق برسالة SMS', 'Verify by SMS')}</small></button>` : ''}<button class="auth-choice" data-method="google" ${firebaseEnabled ? '' : 'disabled'}><span>G</span><b>${L('حساب Google', 'Google account')}</b><small>${L('الاسم والبريد من حسابك', 'Use your Google name and email')}</small></button></div><p class="form-error" id="form-error" aria-live="polite"></p><button class="skip-link" id="back-welcome">${L('رجوع', 'Back')}</button>`,
    );
    step.querySelectorAll('[data-method]').forEach(
      (button) =>
        (button.onclick = () => {
          method = button.dataset.method;
          if (method === 'google') continueGoogle();
          else method === 'email' ? showEmail() : showPhone();
        }),
    );
    step.querySelector('#back-welcome').onclick = showIntro;
  };
  const showIntro = async () => {
    await fadeTo(
      `<span class="section-index">A SPACE FOR YOUR NEXT CHAPTER</span><h1>${t('welcome')},<br><em>curious mind.</em></h1><p>${t('intro')}</p><button class="button primary" id="begin">${t('continue')} ${icon('arrow')}</button><button class="skip-link" id="guest">${t('skip')}</button>`,
    );
    step.querySelector('#begin').onclick = showMethod;
    step.querySelector('#guest').onclick = guest;
  };
  const showExistingPassword = async () => {
    await fadeTo(
      `<span class="section-index">${L('حساب موجود', 'EXISTING ACCOUNT')}</span><h1>${L('أهلًا بعودتك', 'Welcome back')}</h1><p>${L('هذا البريد مرتبط بحساب بالفعل. سجّل الدخول بكلمة المرور أو استعدها من بريدك.', 'This email already has an account. Sign in with your password or reset it using your email.')}</p><form id="login-form"><label>${L('البريد الإلكتروني', 'Email')}<input name="email" type="email" value="${attr(email)}" readonly></label><label>${t('authPassword')}<input name="password" type="password" required autocomplete="current-password"></label><p class="form-error" id="form-error" aria-live="polite"></p><button class="button primary" type="submit">${L('تسجيل الدخول', 'Sign in')} ${icon('arrow')}</button></form><button class="skip-link" id="reset-password">${L('نسيت كلمة المرور؟ أرسل رابط استعادة', 'Forgot your password? Send a reset link')}</button><button class="skip-link" id="email-link-login">${L('الدخول برابط البريد بدل كلمة المرور', 'Sign in with an email link instead')}</button><button class="skip-link" id="back-method">${L('استخدم بريدًا أو طريقة أخرى', 'Use another email or method')}</button>`,
    );
    step.querySelector('#email-link-login').onclick = async () => {
      const button = step.querySelector('#email-link-login');
      button.disabled = true;
      try {
        const auth = await import('/firebase-auth.js');
        await auth.sendEmailSignInLink(email);
        showEmailLinkSent();
      } catch (error) {
        showError(readableAuthError(error));
        button.disabled = false;
      }
    };
    step.querySelector('#reset-password').onclick = async () => {
      const button = step.querySelector('#reset-password');
      button.disabled = true;
      try {
        const auth = await import('/firebase-auth.js');
        await auth.sendPasswordReset(email);
        showError(
          L(
            'لو كان لهذا البريد حساب، هتوصلك رسالة فيها رابط آمن لاختيار كلمة مرور جديدة. افحص الوارد والرسائل غير المرغوب فيها.',
            'If an account exists for this email, a secure password-reset link is on its way. Check your inbox and spam folder.',
          ),
        );
        button.textContent = L('تم طلب رابط الاستعادة', 'Reset link requested');
      } catch (error) {
        showError(readableAuthError(error));
        button.disabled = false;
      }
    };
    step.querySelector('#back-method').onclick = showMethod;
    step.querySelector('#login-form').onsubmit = async (e) => {
      e.preventDefault();
      // Read the form before any await: e.currentTarget is null once the event has finished dispatching.
      const form = e.currentTarget,
        button = form.querySelector('[type=submit]'),
        password = form.elements.password.value;
      button.disabled = true;
      try {
        const auth = await import('/firebase-auth.js'),
          user = await auth.signInEmail(email, password);
        // A verified account without a saved profile continues to the details step instead of failing.
        await completeExisting(user, true);
      } catch (error) {
        showError(readableAuthError(error));
        button.disabled = false;
      }
    };
  };
  const continueEmail = async () => {
    const value = step.querySelector('[name=email]').value.trim().toLowerCase();
    if (!/^\S+@\S+\.\S+$/.test(value)) {
      showError(L('اكتب بريدًا إلكترونيًا صحيحًا.', 'Enter a valid email address.'));
      return;
    }
    email = value;
    const button = step.querySelector('#email-continue');
    button.disabled = true;
    button.classList.add('is-loading');
    try {
      const auth = await import('/firebase-auth.js');
      if (await auth.checkEmailExists(email)) {
        showExistingPassword();
        return;
      }
      await auth.sendEmailSignInLink(email);
      showEmailLinkSent();
    } catch (error) {
      if (error.status === 409 || /already linked|already in use|already exists/i.test(error.message)) {
        showExistingPassword();
        showToast(L('البريد مرتبط بحساب بالفعل.', 'That email already has an account.'));
      } else {
        showError(error.message || L('تعذر إرسال رابط التأكيد.', 'Could not send the verification link.'));
        button.disabled = false;
        button.classList.remove('is-loading');
      }
    }
  };
  const showEmail = async () => {
    method = 'email';
    await fadeTo(
      `<span class="section-index">${L('البريد · تحقق ١/٢', 'EMAIL · VERIFY 1/2')}</span><h1>${L('اكتب بريدك', 'Enter your email')}</h1><p>${L('هنرسل رابط تأكيد آمن من Firebase. افتحه لإثبات ملكية بريدك، وبعدها أنشئ كلمة المرور. البريد المرتبط بحساب سيحوّلك لتسجيل الدخول.', 'Firebase will send a secure sign-in link. Open it to verify your email, then create a password. Existing accounts will be sent to sign in.')}</p><form id="email-form"><label>${L('البريد الإلكتروني', 'Email address')}<input name="email" type="email" inputmode="email" autocomplete="email" required placeholder="name@example.com" value="${attr(email)}"></label><p class="form-error" id="form-error" aria-live="polite"></p><button id="email-continue" class="button primary" type="submit">${t('continue')} ${icon('arrow')}</button></form><button class="skip-link" id="back-method">${L('رجوع لطرق التسجيل', 'Back to sign-in options')}</button>`,
    );
    step.querySelector('#email-form').onsubmit = (e) => {
      e.preventDefault();
      continueEmail();
    };
    step.querySelector('#back-method').onclick = showMethod;
  };
  const showEmailLinkSent = async () => {
    await fadeTo(
      `<span class="section-index">${L('تحقق من بريدك', 'CHECK YOUR EMAIL')}</span><h1>${L('افتح رابط التأكيد', 'Open the verification link')}</h1><p>${L('أرسلنا رابط تسجيل آمن إلى', 'A secure sign-in link was sent to')} <b>${esc(email)}</b>. ${L('افتحه في هذا المتصفح؛ ستنتقل تلقائيًا لإكمال التسجيل.', 'Open it in this browser to continue your registration.')}</p>${spamTip(L)}<button class="button primary" id="resend-link">${L('إعادة إرسال الرابط', 'Resend link')} ${icon('arrow')}</button><p class="form-error" id="form-error" aria-live="polite"></p><button class="skip-link" id="change-email">${L('استخدم بريدًا آخر', 'Use another email')}</button>`,
    );
    step.querySelector('#resend-link').onclick = () => {
      showEmail().then(() => {
        step.querySelector('[name=email]').value = email;
        continueEmail();
      });
    };
    step.querySelector('#change-email').onclick = showEmail;
  };
  const showEmailLinkCompletion = async () => {
    method = 'email';
    const savedEmail =
      localStorage.getItem('cs-pending-email-link') || sessionStorage.getItem('cs-pending-email-link') || '';
    email = savedEmail;
    await fadeTo(
      `<span class="section-index">${L('تأكيد البريد', 'VERIFY YOUR EMAIL')}</span><h1>${L('أكمل تسجيل الدخول', 'Complete sign-in')}</h1><p>${L('لأمان حسابك، اكتب نفس البريد الذي طلبت عليه رابط التأكيد.', 'For account security, enter the same email address that received the link.')}</p><form id="email-link-form"><label>${L('البريد الإلكتروني', 'Email address')}<input name="email" type="email" inputmode="email" autocomplete="email" required value="${attr(email)}" placeholder="name@example.com"></label><p class="form-error" id="form-error" aria-live="polite"></p><button class="button primary" type="submit">${L('تأكيد ومتابعة', 'Verify and continue')} ${icon('arrow')}</button></form>`,
    );
    step.querySelector('#email-link-form').onsubmit = async (e) => {
      e.preventDefault();
      email = e.currentTarget.elements.email.value.trim().toLowerCase();
      const button = e.currentTarget.querySelector('[type=submit]');
      button.disabled = true;
      try {
        const auth = await import('/firebase-auth.js');
        authUser = await auth.completeEmailSignInLink(email);
        history.replaceState({}, '', '/profile');
        const existing = await auth.loadProfile();
        if (existing) {
          saveProfile({
            ...existing,
            email: existing.email || authUser.email || '',
            phone: existing.phone || authUser.phoneNumber || '',
          });
          await showSuccess(
            L('أهلًا بعودتك!', 'Welcome back!'),
            L('تم تسجيل دخولك إلى حسابك.', 'You are signed in to your account.'),
          );
          return;
        }
        profileDraft = {
          firstName: '',
          fatherName: '',
          lastName: '',
          email,
          phone: '',
          passwordNeeded: true,
        };
        await showPassword();
      } catch (error) {
        showError(
          error.message ||
            L(
              'تعذر تأكيد الرابط. افتحه من الرسالة نفسها ثم أعد المحاولة.',
              'Could not verify the link. Open it from the email and try again.',
            ),
        );
        button.disabled = false;
      }
    };
    // Opened on the same device that asked for the link: the email is already known, so confirm at once.
    if (savedEmail) step.querySelector('#email-link-form').requestSubmit();
  };
  const showPassword = async () => {
    // The checklist under the password needs the email to warn against using its name part.
    ov.dataset.email = email;
    await fadeTo(
      `<span class="section-index">${L('تم التحقق · كلمة المرور', 'VERIFIED · PASSWORD')}</span><h1>${L('أنشئ كلمة مرور', 'Create a password')}</h1><p>${L('اختر كلمة مرور لحماية حسابك. المثال للتوضيح فقط؛ لا تستخدمه كما هو.', 'Choose a password for your account. The example is only a reference; do not use it as-is.')}</p><form id="password-form"><label>${L('كلمة المرور', 'Password')}<input name="password" type="password" minlength="8" autocomplete="new-password" required placeholder="${L('مثال: Ahmed1234', 'Example: Ahmed1234')}"></label><label>${L('تأكيد كلمة المرور', 'Confirm password')}<input name="confirmPassword" type="password" minlength="8" autocomplete="new-password" required></label><p class="form-error" id="form-error" aria-live="polite"></p><button class="button primary" type="submit">${L('متابعة', 'Continue')} ${icon('arrow')}</button></form>`,
    );
    step.querySelector('#password-form').onsubmit = (e) => {
      e.preventDefault();
      const f = new FormData(e.currentTarget),
        password = String(f.get('password') || ''),
        confirmation = String(f.get('confirmPassword') || '');
      const problem = passwordProblem(password, email);
      if (problem || password !== confirmation) {
        showError(problem || L('كلمتا المرور غير متطابقتين.', 'The passwords do not match.'));
        return;
      }
      profileDraft = { ...profileDraft, password };
      showDetails();
    };
  };
  const phoneCountries = [
    ['مصر', '+20'],
    ['السعودية', '+966'],
    ['الإمارات', '+971'],
    ['الكويت', '+965'],
    ['قطر', '+974'],
    ['الأردن', '+962'],
    ['لبنان', '+961'],
    ['المغرب', '+212'],
    ['تونس', '+216'],
    ['الجزائر', '+213'],
    ['السودان', '+249'],
    ['الولايات المتحدة', '+1'],
    ['المملكة المتحدة', '+44'],
    ['تركيا', '+90'],
  ];
  const normalizePhone = (code, raw) => {
    let digits = String(raw || '').replace(/\D/g, '');
    if (digits.startsWith('00' + code.slice(1))) digits = digits.slice(code.length + 1);
    else if (digits.startsWith(code.slice(1))) digits = digits.slice(code.length - 1);
    if (code === '+20') {
      if (digits.startsWith('0')) digits = digits.slice(1);
      if (!/^1[0125]\d{8}$/.test(digits)) return '';
      return '+20' + digits;
    }
    if (digits.startsWith('0')) digits = digits.slice(1);
    return /^\d{7,14}$/.test(digits) ? code + digits : '';
  };
  const showPhone = async () => {
    method = 'phone';
    await fadeTo(
      `<span class="section-index">${L('الهاتف · تحقق برسالة', 'PHONE · SMS VERIFICATION')}</span><h1>${L('اكتب رقم هاتفك', 'Enter your phone number')}</h1><p>${L('مفتاح مصر +20 محدد تلقائيًا. لن يظهر زر إرسال الكود إلا بعد إدخال رقم صحيح.', 'Egypt +20 is selected by default. The verification button appears only after a valid number is entered.')}</p><form id="phone-form"><label>${L('الدولة ومفتاح الاتصال', 'Country calling code')}<select name="country" autocomplete="tel-country-code">${phoneCountries.map(([name, code]) => `<option value="${code}" ${code === '+20' ? 'selected' : ''}>${lang === 'ar' ? name : { '+20': 'Egypt', '+966': 'Saudi Arabia', '+971': 'UAE', '+965': 'Kuwait', '+974': 'Qatar', '+962': 'Jordan', '+961': 'Lebanon', '+212': 'Morocco', '+216': 'Tunisia', '+213': 'Algeria', '+249': 'Sudan', '+1': 'United States', '+44': 'United Kingdom', '+90': 'Turkey' }[code] || name} (${code})</option>`).join('')}</select></label><label>${L('رقم الهاتف', 'Phone number')}<input name="phone" type="tel" inputmode="tel" autocomplete="tel-national" placeholder="01012345678" required></label><small id="phone-hint" aria-live="polite">${L('أرقام مصر: 010 أو 011 أو 012 أو 015.', 'Egyptian mobile numbers start with 010, 011, 012, or 015.')}</small><div id="firebase-recaptcha"></div><button id="send-phone-code" class="button primary" type="button" hidden disabled>${L('إرسال كود SMS', 'Send SMS code')} ${icon('arrow')}</button><div id="phone-code-area" hidden><label>${L('كود SMS', 'SMS code')}<input name="code" inputmode="numeric" autocomplete="one-time-code" pattern="[0-9]{6}" maxlength="6" placeholder="000000"></label><button id="confirm-phone" class="button primary" type="button">${L('تأكيد الرقم', 'Verify phone')} ${icon('arrow')}</button></div><p class="form-error" id="form-error" aria-live="polite"></p></form><button class="skip-link" id="back-method">${L('رجوع لطرق التسجيل', 'Back to sign-in options')}</button>`,
    );
    const form = step.querySelector('#phone-form'),
      input = form.elements.phone,
      country = form.elements.country,
      send = step.querySelector('#send-phone-code'),
      hint = step.querySelector('#phone-hint');
    const update = () => {
      const valid = !!normalizePhone(country.value, input.value);
      send.hidden = !valid;
      send.disabled = !valid;
      hint.textContent = valid
        ? L('الرقم صحيح، يمكنك طلب كود التحقق.', 'Number looks valid. You can request a verification code.')
        : country.value === '+20'
          ? L(
              'أرقام مصر: 010 أو 011 أو 012 أو 015.',
              'Egyptian mobile numbers start with 010, 011, 012, or 015.',
            )
          : L(
              'أدخل رقمًا صحيحًا مع مفتاح الدولة المحدد.',
              'Enter a valid number for the selected country code.',
            );
    };
    input.addEventListener('input', update);
    country.addEventListener('change', update);
    form.elements.code?.addEventListener('input', () => {});
    step.querySelector('#back-method').onclick = showMethod;
    send.onclick = async () => {
      const full = normalizePhone(country.value, input.value);
      if (!full) {
        update();
        return;
      }
      send.disabled = true;
      try {
        const auth = await import('/firebase-auth.js');
        const result = await auth.startPhoneSignIn(full, step.querySelector('#firebase-recaptcha'));
        phoneConfirmation = result.confirmation;
        step.querySelector('#phone-code-area').hidden = false;
        input.readOnly = true;
        country.disabled = true;
        showToast(L('أرسلنا كود التحقق إلى هاتفك.', 'SMS verification code sent.'));
      } catch (error) {
        const code = error.code || '';
        let message = error.message || L('تعذر إرسال رسالة التحقق.', 'Could not send the SMS code.');
        if (code === 'auth/billing-not-enabled')
          message = L(
            'التسجيل برقم الهاتف مش متاح حاليًا. ارجع واختار البريد الإلكتروني أو حساب Google.',
            'Phone sign-in is not available right now. Go back and use email or Google.',
          );
        else if (code === 'auth/argument-error')
          message = L(
            'تعذر تهيئة اختبار الأمان. أعد تحميل الصفحة ثم حاول مرة أخرى.',
            'Security verification could not initialize. Reload the page and try again.',
          );
        else if (code === 'auth/invalid-phone-number')
          message = L(
            'رقم الهاتف غير صالح. راجع مفتاح الدولة والرقم.',
            'That phone number is invalid. Check the country code and number.',
          );
        else if (code === 'auth/too-many-requests' || code === 'auth/quota-exceeded')
          message = L(
            'وصل التحقق إلى حد الرسائل المتاح حاليًا. حاول لاحقًا.',
            'The current SMS verification limit has been reached. Try again later.',
          );
        else if (code === 'auth/credential-already-in-use' || code === 'auth/phone-number-already-exists')
          message = L(
            'رقم الهاتف مرتبط بحساب بالفعل. استخدم تسجيل الدخول أو رقمًا آخر.',
            'That phone number is already linked to an account. Sign in or use another number.',
          );
        showError(message);
        send.disabled = false;
      }
    };
    step.querySelector('#confirm-phone').onclick = async () => {
      const code = form.elements.code.value.trim(),
        button = step.querySelector('#confirm-phone');
      button.disabled = true;
      try {
        if (!phoneConfirmation) throw Error(L('اطلب كود التحقق أولًا.', 'Request a code first.'));
        const auth = await import('/firebase-auth.js');
        authUser = await auth.confirmPhoneSignIn(phoneConfirmation, code);
        await completeExisting(authUser, true);
      } catch (error) {
        showError(error.message);
        button.disabled = false;
      }
    };
  };
  const completeExisting = async (user, allowNew = false) => {
    const auth = await import('/firebase-auth.js');
    let current = null;
    try {
      current = await auth.loadProfile();
    } catch {}
    if (current) {
      saveProfile({
        ...current,
        email: current.email || user.email || '',
        phone: current.phone || user.phoneNumber || '',
      });
      showSuccess(
        L('أهلًا بعودتك!', 'Welcome back!'),
        L('تم تسجيل دخولك إلى حسابك.', 'You are signed in to your account.'),
      );
      return;
    }
    if (!allowNew && user.emailVerified && method === 'google') {
      authUser = user;
      profileDraft = {
        firstName: (user.displayName || '').split(/\s+/)[0] || '',
        fatherName: '',
        lastName: (user.displayName || '').split(/\s+/).slice(1).join(' '),
        email: user.email || '',
        phone: user.phoneNumber || '',
        passwordNeeded: false,
      };
      showDetails();
      return;
    }
    if (allowNew) {
      authUser = user;
      profileDraft = {
        firstName: '',
        fatherName: '',
        lastName: '',
        email: user.email || '',
        phone: user.phoneNumber || '',
        passwordNeeded: false,
      };
      showDetails();
      return;
    }
    throw Error(
      L(
        'لم نعثر على ملف مرتبط بالحساب. تواصل مع الدعم.',
        'No profile is linked to this account. Contact support.',
      ),
    );
  };
  const continueGoogle = async () => {
    if (!firebaseEnabled) {
      showMethod();
      showError(t('firebaseNotice'));
      return;
    }
    try {
      const auth = await import('/firebase-auth.js');
      authUser = await auth.signInGoogle();
      await completeExisting(authUser, true);
    } catch (error) {
      showMethod();
      showError(
        error.message || L('تعذر تسجيل الدخول باستخدام Google.', 'Google sign-in could not be completed.'),
      );
    }
  };
  const showDetails = async () => {
    const d = profileDraft || {
      firstName: '',
      fatherName: '',
      lastName: '',
      email: email,
      phone: '',
      passwordNeeded: method === 'email',
    };
    await fadeTo(
      `<span class="section-index">${L('الخطوة التالية · بياناتك', 'NEXT · YOUR DETAILS')}</span><h1>${L('عرّفنا بنفسك', 'Tell us about you')}</h1><p>${L('اكتب اسمك الأول واسم الوالد واسم العائلة. كل الأسماء مطلوبة.', 'Enter your first name, father’s name, and family name. All are required.')}</p><form id="details-form"><div class="profile-name-fields"><label>${L('الاسم الأول', 'First name')}<input name="firstName" required maxlength="50" autocomplete="given-name" value="${attr(d.firstName)}"></label><label>${L('اسم الوالد', 'Father’s name')}<input name="fatherName" required maxlength="50" autocomplete="additional-name" value="${attr(d.fatherName)}"></label><label>${L('اسم العائلة', 'Family name')}<input name="lastName" required maxlength="50" autocomplete="family-name" value="${attr(d.lastName)}"></label></div><fieldset class="gender-choice"><legend>${L('الجنس', 'Gender')}</legend>${[
        ['male', L('ذكر', 'Male')],
        ['female', L('أنثى', 'Female')],
        ['other', L('أفضل عدم الإجابة', 'Prefer not to say')],
      ]
        .map(
          ([value, label]) =>
            `<label class="choice-pill"><input type="radio" name="gender" value="${value}" ${d.gender === value ? 'checked' : ''} required><span>${label}</span></label>`,
        )
        .join(
          '',
        )}</fieldset><p class="form-error" id="form-error" aria-live="polite"></p><button class="button primary" type="submit">${L('متابعة إلى الصورة', 'Continue to photo')} ${icon('arrow')}</button></form>`,
    );
    step.querySelector('#details-form').onsubmit = (e) => {
      e.preventDefault();
      const f = new FormData(e.currentTarget),
        first = String(f.get('firstName') || '').trim(),
        father = String(f.get('fatherName') || '').trim(),
        last = String(f.get('lastName') || '').trim(),
        gender = String(f.get('gender') || '');
      if (!first || !father || !last || !['male', 'female', 'other'].includes(gender)) {
        showError(
          L(
            'أكمل الاسم الأول واسم الوالد واسم العائلة والجنس.',
            'Complete your first, father’s, and family names, and select gender.',
          ),
        );
        return;
      }
      profileDraft = {
        ...d,
        firstName: first,
        fatherName: father,
        lastName: last,
        gender,
      };
      showPhoto();
    };
  };
  const showPhoto = async () => {
    const initial = avatarForGender(profileDraft?.gender || 'other');
    await fadeTo(
      `<span class="section-index">${L('الخطوة الأخيرة · صورتك', 'LAST STEP · YOUR PHOTO')}</span><h1>${L('اختر صورتك', 'Choose a profile photo')}</h1><p>${L('اختر رسمة من المجموعة أو ارفع صورة من جهازك. الصورة اختيارية.', 'Choose an illustration or upload a photo. Adding a photo is optional.')}</p><form id="photo-form"><div class="avatar-preview-wrap"><img class="avatar-preview" src="${attr(initial)}" alt="${t('profilePhoto')}"></div><input type="hidden" name="picture" value="${attr(initial)}">${avatarGallery(initial)}<label class="upload-drop">${icon('folder')}<span><b>${t('uploadPhoto')}</b><small>PNG · JPG · WEBP · ${L('لحد 3.5 ميجا', 'up to 3.5 MB')}</small></span><input name="profileFile" type="file" accept="image/png,image/jpeg,image/webp"></label><p class="form-error" id="form-error" aria-live="polite"></p><button class="button primary" type="submit">${L('إنشاء الحساب', 'Create account')} ${icon('arrow')}</button></form><button class="skip-link" id="skip-photo">${L('المتابعة بدون صورة', 'Continue without a photo')}</button>`,
    );
    const form = step.querySelector('#photo-form');
    wireAvatarPicker(form);
    step.querySelector('#skip-photo').onclick = () => submitProfile(form, true);
    form.onsubmit = (e) => {
      e.preventDefault();
      submitProfile(form, false);
    };
  };
  const submitProfile = async (form, skipPhoto) => {
    const f = new FormData(form);
    let picture = skipPhoto
      ? avatarForGender(profileDraft?.gender || 'other')
      : String(f.get('picture') || avatarForGender(profileDraft?.gender || 'other'));
    const file = f.get('profileFile');
    if (!skipPhoto && file?.size) {
      if (file.size > 3_500_000) {
        showError(t('imageTooLarge'));
        return;
      }
      try {
        picture = await fileAsDataUrl(file);
      } catch {
        showError(L('تعذر قراءة الصورة. جرّب صورة أخرى.', 'Could not read that image. Try another one.'));
        return;
      }
    }
    profileDraft = { ...profileDraft, picture };
    const button = form.querySelector('[type=submit]');
    button.disabled = true;
    button.classList.add('is-loading');
    button.textContent = t('signingIn');
    try {
      const auth = await import('/firebase-auth.js');
      if (method === 'email') {
        if (!authUser) throw Error(L('افتح رابط التأكيد أولًا.', 'Open the verification link first.'));
        await auth.setEmailPassword(email, profileDraft.password);
      }
      if (!authUser) throw Error(L('أكمل التحقق أولًا.', 'Complete verification first.'));
      const name = [profileDraft.firstName, profileDraft.fatherName, profileDraft.lastName]
        .filter(Boolean)
        .join(' ');
      const saved = await auth.persistProfile({
        name,
        firstName: profileDraft.firstName,
        fatherName: profileDraft.fatherName,
        lastName: profileDraft.lastName,
        gender: profileDraft.gender,
        picture,
      });
      sessionStorage.removeItem('cs-pending-profile');
      saveProfile({
        ...saved,
        email: saved.email || email || '',
        phone: saved.phone || profileDraft.phone || '',
      });
      // Whether the owner's notification email went out is the team's concern, not the student's.
      showSuccess(
        L('أهلًا بك في مجتمعنا!', 'Welcome to the community!'),
        L(
          'اكتمل تسجيلك. تقدر تعدّل بياناتك وصورتك في أي وقت من صفحة ملفك.',
          'Your registration is complete. You can edit your details and photo any time from your profile.',
        ),
      );
    } catch (error) {
      showError(error.message || t('updateError'));
      button.disabled = false;
      button.classList.remove('is-loading');
      button.innerHTML = `${L('إنشاء الحساب', 'Create account')} ${icon('arrow')}`;
    }
  };
  const showSuccess = async (title, copy) => {
    await fadeTo(
      `<div class="signup-success"><span class="success-mark">✓</span><span class="section-index">CAPITAL SCIENCE · COMMUNITY</span><h1>${title}</h1><p>${copy}</p><button id="enter-site" class="button primary">${L('ادخل للموقع', 'Enter the site')} ${icon('arrow')}</button></div>`,
    );
    // The page behind the overlay was drawn for a signed-out visitor; redraw it with the new profile.
    step.querySelector('#enter-site').onclick = () => {
      closeOverlay();
      render();
    };
  };
  ov.querySelector('#begin').onclick = showMethod;
  const returningEmail = localStorage.getItem('cs-returning-email');
  if (returningEmail && !legacyProfile && !signInLink) {
    localStorage.removeItem('cs-returning-email');
    email = returningEmail;
    showEmail().then(() =>
      showToast(
        L(
          'أهلًا بعودتك! الموقع اتنقل لرابط جديد، فسجّل دخولك مرة واحدة بنفس حسابك.',
          'Welcome back! The site moved, so sign in once with the same account.',
        ),
      ),
    );
  } else if (legacyProfile) {
    method = legacyProfile.email ? 'email' : 'phone';
    email = legacyProfile.email || '';
    showMethod();
  } else if (new URLSearchParams(location.search).get('mode') === 'signIn') {
    import('/firebase-auth.js')
      .then((auth) => auth.isEmailSignInLink())
      .then((isLink) => {
        if (isLink) showEmailLinkCompletion();
      })
      .catch(() => {});
  }
}

export { onboarding };
