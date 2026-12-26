import { atom } from '/site/home.js';
import { loadMailbox, renderSuggestions, setMailboxSeen, wireChat } from '/site/mailbox.js';
import { render } from '/site/router.js';
import { clearProfile, getProfile, saveProfile } from '/site/session.js';
import { slidesWord } from '/site/shell.js';
import { firebaseEnabled, lang, phoneAuthEnabled, t } from '/site/state.js';
import {
  attr,
  avatarForGender,
  avatarGallery,
  avatarSrc,
  avatars,
  esc,
  fmt,
  icon,
  reduceMotion,
  showToast,
} from '/site/ui.js';

// Profile tabs: overview, details, photo, messages, account. The last tab is remembered per session.
const profileTabs = [
  ['overview', 'نظرة عامة', 'Overview', 'atom'],
  ['details', 'بياناتي', 'Details', 'user'],
  ['photo', 'صورتي', 'Photo', 'spark'],
  ['messages', 'رسائلي', 'Messages', 'mail'],
  ['account', 'الحساب', 'Account', 'shield'],
];
function profileNamesOf(p) {
  const names = [p.firstName || '', p.fatherName || '', p.lastName || ''];
  if (!names.some(Boolean)) {
    const parts = String(p.name || '')
      .trim()
      .split(/\s+/);
    names[0] = parts.shift() || '';
    names[2] = parts.pop() || '';
    names[1] = parts.join(' ');
  }
  return names;
}
function profilePictureOf(p) {
  const avatar =
    avatars.find((a) => avatarSrc(p.picture) === a.src || avatarSrc(p.picture).endsWith(a.src))?.src ||
    avatarForGender(p.gender);
  const custom =
    /\/uploads\//.test(p.picture || '') ||
    /^data:image\/(png|jpeg|webp);base64,/.test(p.picture || '') ||
    /^https:\/\//.test(p.picture || '');
  return { avatar, picture: custom ? p.picture : avatar, custom };
}
// What a complete profile needs; each item links to the tab that fixes it.
function profileChecklist(p) {
  const names = profileNamesOf(p),
    L = (ar, en) => (lang === 'ar' ? ar : en);
  return [
    [names.every(Boolean), L('الاسم الثلاثي كامل', 'Full three-part name'), 'details'],
    [['male', 'female', 'other'].includes(p.gender), L('الجنس', 'Gender'), 'details'],
    [Boolean(p.picture), L('صورة أو رسمة شخصية', 'A photo or portrait'), 'photo'],
    [Boolean(p.email || p.phone), L('وسيلة تواصل موثّقة', 'A verified contact'), 'account'],
  ];
}
function profilePage() {
  const p = getProfile(),
    L = (ar, en) => (lang === 'ar' ? ar : en);
  if (!p)
    return `<main class="page profile-page"><section class="profile-welcome"><div class="profile-cover" aria-hidden="true">${atom('small')}</div><div class="profile-welcome-body"><span class="profile-empty-icon">${icon('user')}</span><h1 tabindex="-1">${t('profile')}</h1><p>${firebaseEnabled ? t('privacy') : t('firebaseNotice')}</p><ul class="profile-perks"><li>${icon('mail')} ${L('صندوق رسائل خاص من إدارة الموقع', 'A private inbox from the site team')}</li><li>${icon('user')} ${L('صورتك وبياناتك محفوظة على أي جهاز', 'Your photo and details on every device')}</li><li>${icon('shield')} ${L('حساب موثّق ببريدك أو Google', 'A verified account with email or Google')}</li></ul><button class="button primary" id="create-profile" ${firebaseEnabled ? '' : 'disabled'}>${t('createProfile')} ${icon('arrow')}</button></div></section></main>`;
  const names = profileNamesOf(p),
    { avatar, picture } = profilePictureOf(p),
    checklist = profileChecklist(p),
    done = checklist.filter(([ok]) => ok).length,
    percent = Math.round((done / checklist.length) * 100),
    tab = profileTabs.some(([id]) => id === sessionStorage.getItem('cs-profile-tab'))
      ? sessionStorage.getItem('cs-profile-tab')
      : 'overview',
    pendingEmail = sessionStorage.getItem('cs-pending-email-change') || '',
    canSave = firebaseEnabled && p.id,
    joined = p.createdAt?._seconds || p.createdAt?.seconds,
    contact = p.email || p.phone || '';
  const panel = (id, html) =>
    `<section class="profile-panel" id="profile-panel-${id}" role="tabpanel" aria-labelledby="profile-tab-${id}" ${id === tab ? '' : 'hidden'}>${html}</section>`;
  const hero = `<section class="profile-hero"><div class="profile-cover" aria-hidden="true">${atom('small')}</div><div class="profile-hero-body"><div class="profile-avatar-wrap"><img class="profile-photo" src="${attr(picture)}" alt="${t('profilePhoto')}"><button class="photo-edit" type="button" data-go-tab="photo" aria-label="${L('تغيير الصورة', 'Change photo')}" title="${L('تغيير الصورة', 'Change photo')}">${icon('user')}</button></div><div class="profile-identity"><h1 tabindex="-1">${esc(p.name)}</h1>${contact ? `<p class="profile-contact"><span dir="ltr">${esc(contact)}</span><span class="verified-badge">${icon('shield')} ${L('موثّق', 'Verified')}</span></p>` : ''}<div class="profile-chips">${p.id ? `<button class="profile-chip" id="copy-account-id" type="button" title="${L('نسخ رقم الحساب', 'Copy account ID')}">${icon('file')} <span dir="ltr">ID ··${esc(String(p.id).slice(-6))}</span></button>` : ''}${joined ? `<span class="profile-chip">${icon('spark')} ${L('عضو من', 'Member since')} ${esc(new Date(joined * 1000).toLocaleDateString(lang === 'ar' ? 'ar-EG' : 'en-US', { month: 'long', year: 'numeric' }))}</span>` : ''}<span class="profile-chip">${icon('check')} ${L('الملف مكتمل', 'Profile complete')} ${fmt(percent)}${lang === 'ar' ? '٪' : '%'}</span></div></div><button class="button ghost profile-logout" id="logout">${icon('logout')} <span>${t('logout')}</span></button></div><nav class="profile-tabs" role="tablist" aria-label="${L('أقسام الملف', 'Profile sections')}">${profileTabs
    .map(
      ([id, ar, en, ic]) =>
        `<button class="profile-tab" id="profile-tab-${id}" role="tab" type="button" data-tab="${id}" aria-controls="profile-panel-${id}" aria-selected="${id === tab}">${icon(ic)}<span>${L(ar, en)}</span>${id === 'messages' ? '<b class="tab-badge" id="unread-badge" hidden></b>' : ''}</button>`,
    )
    .join('')}</nav></section>`;
  const overview = panel(
    'overview',
    `<div class="profile-grid"><article class="profile-card completeness"><div class="ring" style="--p:${percent}" role="img" aria-label="${fmt(percent)}%"><b>${fmt(percent)}${lang === 'ar' ? '٪' : '%'}</b></div><div><h2>${percent === 100 ? L('ملفك مكتمل 🎉', 'Your profile is complete 🎉') : L('كمّل ملفك', 'Complete your profile')}</h2><ul class="checklist">${checklist
      .map(
        ([ok, label, go]) =>
          `<li class="${ok ? 'ok' : ''}">${icon(ok ? 'check' : 'spark')}<span>${label}</span>${ok ? '' : `<button class="link-button" type="button" data-go-tab="${go}">${L('كمّل', 'Fix')}</button>`}</li>`,
      )
      .join(
        '',
      )}</ul></div></article><article class="profile-card inbox-preview"><div class="profile-section-head with-action"><div><h2>${L('آخر الرسائل', 'Latest messages')}</h2></div><button class="link-button" type="button" data-go-tab="messages">${L('كل الرسائل', 'All messages')}</button></div><div id="inbox-preview"><p class="mailbox-loading">${L('جارٍ تحميل الرسائل…', 'Loading messages…')}</p></div></article></div><div class="profile-shortcuts">${[
      ['/slides', 'spark', lang === 'ar' ? 'سلايداتي' : 'My slides', slidesWord()],
      ['/lectures', 'folder', t('lectures'), t('filesSub')],
      ['/subjects', 'users', t('subjects'), t('groups')],
      ['/official', 'shield', t('official'), t('officialLabel')],
    ]
      .map(
        ([href, ic, title, sub]) =>
          `<a class="profile-shortcut" href="${href}" data-route="${href}"><span class="tile-icon">${icon(ic)}</span><span><b>${title}</b><small>${sub}</small></span>${icon('arrow', 'quick-arrow')}</a>`,
      )
      .join('')}</div>`,
  );
  const details = panel(
    'details',
    `<article class="profile-card"><div class="profile-section-head"><h2>${L('البيانات الأساسية', 'Your details')}</h2><p>${L('اسمك بيظهر كده في الموقع وفي رسايل الإدارة.', 'This is how your name appears on the site and in messages from the team.')}</p></div><div class="profile-fields"><label>${L('الاسم الأول', 'First name')}<input name="firstName" value="${attr(names[0])}" required maxlength="50" autocomplete="given-name"></label><label>${L('اسم الوالد', 'Father’s name')}<input name="fatherName" value="${attr(names[1])}" required maxlength="50" autocomplete="additional-name"></label><label>${L('اسم العائلة', 'Family name')}<input name="lastName" value="${attr(names[2])}" required maxlength="50" autocomplete="family-name"></label><fieldset class="gender-choice"><legend>${t('gender')}</legend>${[
      ['male', t('male')],
      ['female', t('female')],
      ['other', t('other')],
    ]
      .map(
        ([value, label]) =>
          `<label class="choice-pill"><input type="radio" name="gender" value="${value}" ${p.gender === value ? 'checked' : ''} required><span>${label}</span></label>`,
      )
      .join('')}</fieldset></div></article>`,
  );
  const photo = panel(
    'photo',
    `<article class="profile-card"><div class="profile-section-head"><h2>${L('الصورة الشخصية', 'Profile photo')}</h2><p>${L('اختار رسمة أو ارفع صورتك. التغيير بيظهر فوق على طول، ويتحفظ لما تدوس حفظ.', 'Pick a portrait or upload a photo. It previews above right away and is saved when you press Save.')}</p></div>${avatarGallery(avatar)}<label class="upload-drop">${icon('folder')}<span><b>${t('uploadPhoto')}</b><small>PNG · JPG · WEBP · ${L('لحد 3.5 ميجا', 'up to 3.5 MB')}</small></span><input type="file" id="profile-upload" accept="image/png,image/jpeg,image/webp"></label></article>`,
  );
  const messages = panel(
    'messages',
    p.id
      ? `<article class="profile-card mailbox-card chat-card"><div class="chat-head"><span class="chat-team-avatar"><img src="/favicon.svg" alt="" width="42" height="42"></span><div><h2>${L('إدارة الموقع', 'Site team')}</h2><p>${L('محادثة خاصة بينك وبين الإدارة', 'A private conversation with the site team')}</p></div><button class="icon-btn" id="refresh-mailbox" type="button" aria-label="${L('تحديث', 'Refresh')}" title="${L('تحديث', 'Refresh')}">${icon('refresh')}</button></div><div id="mailbox-list" class="chat-thread" aria-live="polite"><p class="mailbox-loading">${L('جارٍ تحميل الرسائل…', 'Loading messages…')}</p></div><div class="chat-suggest" id="chat-suggest" aria-label="${L('اقتراحات تبدأ بيها', 'Suggestions to start with')}"></div><form class="chat-compose" id="chat-compose"><textarea name="message" rows="1" maxlength="2000" required placeholder="${L('اكتب رسالتك للإدارة…', 'Write to the site team…')}" aria-label="${L('رسالتك', 'Your message')}"></textarea><button class="button primary chat-send" type="submit" aria-label="${L('إرسال', 'Send')}">${icon('arrow')}<span>${L('إرسال', 'Send')}</span></button></form><p class="form-error" id="chat-error" aria-live="polite"></p></article>`
      : `<article class="profile-card mailbox-card"><h2>${L('صندوق الرسائل', 'Inbox')}</h2><p>${t('legacyProfile')}</p><button class="button primary" id="link-existing-account">${L('تسجيل الدخول وربط الملف', 'Sign in and link profile')} ${icon('arrow')}</button></article>`,
  );
  const account = panel(
    'account',
    `<article class="profile-card"><div class="profile-section-head"><h2>${L('بيانات الحساب', 'Account')}</h2></div><dl class="account-facts"><div><dt>${L('رقم الحساب', 'Account ID')}</dt><dd dir="ltr">${esc(p.id || '—')}</dd></div><div><dt>${p.email ? L('البريد الإلكتروني', 'Email') : L('الهاتف', 'Phone')}</dt><dd dir="ltr">${esc(contact || '—')}</dd></div><div><dt>${L('الخصوصية', 'Privacy')}</dt><dd>${t('emailPrivate')}</dd></div></dl></article>${
      p.id
        ? `<article class="profile-card contact-change-card"><div class="profile-section-head"><h2>${phoneAuthEnabled ? L('تغيير البريد أو الهاتف', 'Change email or phone') : L('تغيير البريد الإلكتروني', 'Change email')}</h2><p>${L('لا يعتمد أي تغيير قبل تأكيد ملكية وسيلة التواصل الجديدة.', 'A new contact method is not saved until you verify it.')}</p></div><div class="contact-change-row"><label>${L('البريد الجديد', 'New email')}<input id="new-contact-email" type="email" inputmode="email" autocomplete="email" placeholder="name@example.com" dir="ltr"></label><button class="button ghost" id="send-email-change" type="button" hidden disabled>${L('إرسال رابط التحقق', 'Send verification link')}</button></div><p id="email-change-status" class="contact-status" aria-live="polite">${pendingEmail ? esc(L(`مستني تأكيد ${pendingEmail}. افتح الرابط اللي وصلك وبعدين دوس الزرار.`, `Waiting for ${pendingEmail}. Open the link you received, then press the button.`)) : ''}</p><button class="button ghost" id="refresh-email-change" type="button" ${pendingEmail ? '' : 'hidden'}>${L('تحققت من الرابط · تحديث الملف', 'I verified the link · Refresh profile')}</button>${
            phoneAuthEnabled
              ? `<div class="contact-change-row phone-change-row"><label>${L('مفتاح الدولة', 'Country code')}<select id="new-phone-country"><option value="+20" selected>مصر (+20)</option><option value="+966">السعودية (+966)</option><option value="+971">الإمارات (+971)</option><option value="+965">الكويت (+965)</option><option value="+974">قطر (+974)</option><option value="+962">الأردن (+962)</option><option value="+1">United States (+1)</option><option value="+44">United Kingdom (+44)</option></select></label><label>${L('رقم الهاتف الجديد', 'New phone number')}<input id="new-contact-phone" type="tel" inputmode="tel" autocomplete="tel-national" placeholder="01012345678" dir="ltr"></label><button class="button ghost" id="send-phone-change" type="button" hidden disabled>${L('إرسال كود SMS', 'Send SMS code')}</button></div><div id="firebase-phone-update-recaptcha"></div><div id="phone-change-code-area" hidden><label>${L('كود SMS', 'SMS code')}<input id="phone-change-code" inputmode="numeric" autocomplete="one-time-code" maxlength="6" placeholder="000000" dir="ltr"></label><button class="button ghost" id="confirm-phone-change" type="button">${L('تأكيد الرقم', 'Verify phone')}</button></div><p id="phone-change-status" class="contact-status" aria-live="polite"></p>`
              : ''
          }</article>`
        : ''
    }<article class="profile-card danger-card"><div><h2>${t('logout')}</h2><p>${L('هتخرج من الحساب على الجهاز ده بس.', 'Signs you out on this device only.')}</p></div><button class="button ghost" type="button" data-logout>${icon('logout')} ${t('logout')}</button></article>`,
  );
  // The details and photo tabs share one form, so a single save bar saves both.
  return `<main class="page profile-page">${hero}<form id="profile-form" class="profile-form" novalidate><input type="hidden" name="picture" id="profile-picture" value="${attr(picture)}">${overview}${details}${photo}<div class="profile-save-bar" hidden><p class="profile-save-note">${L('عندك تعديلات لسه متحفظتش.', 'You have unsaved changes.')}</p><p id="profile-error" class="form-error" aria-live="polite"></p><button class="button ghost" type="button" id="discard-profile">${L('تراجع', 'Discard')}</button><button class="button primary" type="submit" ${canSave ? '' : 'disabled'}>${t('saveProfile')} ${icon('arrow')}</button></div></form>${messages}${account}</main>`;
}

function wireAvatarPicker(root) {
  const hidden = root.querySelector('[name="picture"]'),
    upload = root.querySelector('input[type="file"]'),
    preview =
      root.querySelector('.profile-photo,.avatar-preview') || document.querySelector('.profile-photo');
  root.querySelectorAll('[name="avatar-choice"]').forEach((r) =>
    r.addEventListener('change', () => {
      if (r.checked) {
        root.dataset.avatarManual = 'true';
        hidden.value = r.value;
        if (upload) upload.value = '';
        if (preview) preview.src = r.value;
        root.dispatchEvent(new Event('input', { bubbles: true }));
      }
    }),
  );
  upload?.addEventListener('change', async () => {
    const file = upload.files?.[0];
    if (!file) return;
    if (file.size > 3_500_000) {
      upload.value = '';
      const error = root.querySelector('.form-error');
      if (error) error.textContent = t('imageTooLarge');
      return;
    }
    root.dataset.avatarManual = 'true';
    hidden.value = await fileAsDataUrl(file);
    root.querySelectorAll('[name="avatar-choice"]').forEach((r) => (r.checked = false));
    if (preview) preview.src = hidden.value;
    root.dispatchEvent(new Event('input', { bubbles: true }));
  });
}
function fileAsDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const image = new Image();
      image.onload = () => {
        const scale = Math.min(1, 1000 / Math.max(image.naturalWidth, image.naturalHeight)),
          canvas = document.createElement('canvas');
        canvas.width = Math.round(image.naturalWidth * scale);
        canvas.height = Math.round(image.naturalHeight * scale);
        canvas.getContext('2d').drawImage(image, 0, 0, canvas.width, canvas.height);
        let quality = 0.82,
          data = canvas.toDataURL('image/jpeg', quality);
        while (data.length > 650000 && quality > 0.35) {
          quality -= 0.1;
          data = canvas.toDataURL('image/jpeg', quality);
        }
        if (data.length > 650000) return reject(Error('Choose a smaller image.'));
        resolve(data);
      };
      image.onerror = reject;
      image.src = reader.result;
    };
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}
const openSignup = (legacy) => import('/site/onboarding.js').then((m) => m.onboarding(true, legacy));
function wireProfile() {
  const form = document.querySelector('#profile-form'),
    legacy = getProfile(),
    L = (ar, en) => (lang === 'ar' ? ar : en);
  document.querySelector('#create-profile')?.addEventListener('click', () => openSignup());
  document.querySelector('#link-existing-account')?.addEventListener('click', () => openSignup(legacy));
  const logout = async () => {
    try {
      const auth = await import('/firebase-auth.js');
      await auth.signOutFirebase();
    } catch {}
    clearProfile();
    sessionStorage.removeItem('cs-pending-email-change');
    sessionStorage.removeItem('cs-profile-tab');
    render();
    showToast(t('loggedOut'));
  };
  document.querySelectorAll('#logout, [data-logout]').forEach((b) => b.addEventListener('click', logout));
  if (!form) return;
  // Tabs: switch panels in place (no URL change) and remember the choice for this session.
  const setTab = (id, focus = false) => {
    document.querySelectorAll('.profile-tab').forEach((b) => {
      const on = b.dataset.tab === id;
      b.setAttribute('aria-selected', String(on));
      b.tabIndex = on ? 0 : -1;
      if (on && focus) b.focus();
    });
    document.querySelectorAll('.profile-panel').forEach((panel) => {
      panel.hidden = panel.id !== `profile-panel-${id}`;
    });
    sessionStorage.setItem('cs-profile-tab', id);
    updateSaveBar();
    if (id === 'messages') {
      setMailboxSeen(0);
      loadMailbox({ quiet: true });
    }
  };
  const tabs = [...document.querySelectorAll('.profile-tab')];
  tabs.forEach((b, i) => {
    b.tabIndex = b.getAttribute('aria-selected') === 'true' ? 0 : -1;
    b.addEventListener('click', () => setTab(b.dataset.tab));
    b.addEventListener('keydown', (e) => {
      const step = {
        ArrowLeft: lang === 'ar' ? 1 : -1,
        ArrowRight: lang === 'ar' ? -1 : 1,
      }[e.key];
      if (!step) return;
      e.preventDefault();
      setTab(tabs[(i + step + tabs.length) % tabs.length].dataset.tab, true);
    });
  });
  document.querySelectorAll('[data-go-tab]').forEach((b) =>
    b.addEventListener('click', () => {
      setTab(b.dataset.goTab);
      document.querySelector('.profile-tabs')?.scrollIntoView({
        behavior: reduceMotion() ? 'auto' : 'smooth',
        block: 'start',
      });
    }),
  );
  // Show the save bar only while the details or photo differ from what is saved.
  const saveBar = document.querySelector('.profile-save-bar'),
    snapshot = () =>
      JSON.stringify([...new FormData(form)].filter(([k]) => k !== 'profileFile' && k !== 'avatar-choice')),
    initial = snapshot();
  function updateSaveBar() {
    if (saveBar) saveBar.hidden = snapshot() === initial;
  }
  form.addEventListener('input', updateSaveBar);
  form.addEventListener('change', () => setTimeout(updateSaveBar, 0));
  document.querySelector('#discard-profile')?.addEventListener('click', () => render());
  updateSaveBar();
  document.querySelector('#copy-account-id')?.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(String(getProfile()?.id || ''));
      showToast(L('اتنسخ رقم الحساب.', 'Account ID copied.'));
    } catch {
      showToast(
        L('تعذر النسخ. حدّد الرقم وانسخه يدويًا.', 'Could not copy. Select the ID and copy it manually.'),
      );
    }
  });
  loadMailbox();
  wireChat();
  document.querySelector('#refresh-mailbox')?.addEventListener('click', () => loadMailbox());
  // Replies arrive through the live check; this clock only brings the suggestions back after a quiet spell.
  const suggestClock = setInterval(() => {
    if (!document.querySelector('#chat-suggest')) return clearInterval(suggestClock);
    renderSuggestions();
  }, 30_000);
  wireAvatarPicker(form);
  const profile = () => getProfile() || {},
    emailInput = document.querySelector('#new-contact-email'),
    emailButton = document.querySelector('#send-email-change'),
    emailStatus = document.querySelector('#email-change-status');
  const phoneInput = document.querySelector('#new-contact-phone'),
    phoneCountry = document.querySelector('#new-phone-country'),
    phoneButton = document.querySelector('#send-phone-change'),
    phoneStatus = document.querySelector('#phone-change-status');
  let phoneVerification = null,
    pendingEmailChange = sessionStorage.getItem('cs-pending-email-change') || '';
  const normalizedPhone = () => {
    let digits = String(phoneInput?.value || '').replace(/\D/g, ''),
      code = phoneCountry?.value || '+20';
    if (digits.startsWith('00' + code.slice(1))) digits = digits.slice(code.length + 1);
    else if (digits.startsWith(code.slice(1))) digits = digits.slice(code.length - 1);
    if (code === '+20') {
      if (digits.startsWith('0')) digits = digits.slice(1);
      return /^1[0125]\d{8}$/.test(digits) ? '+20' + digits : '';
    }
    if (digits.startsWith('0')) digits = digits.slice(1);
    return /^\d{7,14}$/.test(digits) ? code + digits : '';
  };
  const checkEmail = () => {
    if (!emailInput || !emailButton) return;
    const value = emailInput.value.trim().toLowerCase(),
      valid =
        /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value) && value !== String(profile().email || '').toLowerCase();
    emailButton.hidden = !valid;
    emailButton.disabled = !valid;
    if (emailStatus && !value) emailStatus.textContent = '';
  };
  emailInput?.addEventListener('input', checkEmail);
  emailButton?.addEventListener('click', async () => {
    const value = emailInput.value.trim().toLowerCase();
    emailButton.disabled = true;
    emailStatus.textContent = '';
    try {
      const auth = await import('/firebase-auth.js');
      await auth.checkContactAvailability({ email: value });
      await auth.requestEmailChange(value);
      pendingEmailChange = value;
      sessionStorage.setItem('cs-pending-email-change', value);
      document.querySelector('#refresh-email-change').hidden = false;
      emailStatus.textContent = L(
        'أرسلنا رابط التأكيد إلى البريد الجديد. لن يتغير بريد الحساب قبل فتح الرابط. لو مش لاقيه بص في الـ Spam.',
        'A verification link was sent to the new email. Your account will keep the current email until the link is opened.',
      );
    } catch (error) {
      const message =
        error.status === 409 || /already|in use|exists/i.test(error.message)
          ? L(
              'البريد الإلكتروني مسجل بالفعل لحساب آخر.',
              'That email is already registered to another account.',
            )
          : error.message;
      emailStatus.textContent = message;
      emailButton.disabled = false;
    }
  });
  document.querySelector('#refresh-email-change')?.addEventListener('click', async (event) => {
    const button = event.currentTarget;
    button.disabled = true;
    try {
      const auth = await import('/firebase-auth.js'),
        user = await auth.refreshCurrentUser();
      if (!pendingEmailChange || user.email?.toLowerCase() !== pendingEmailChange)
        throw Error(
          L(
            'افتح رابط تأكيد البريد الجديد أولًا ثم ارجع هنا.',
            'Open the new email verification link first, then return here.',
          ),
        );
      const p = profile(),
        saved = await auth.persistProfile({
          name: p.name,
          firstName: p.firstName || '',
          fatherName: p.fatherName || '',
          lastName: p.lastName || '',
          gender: p.gender,
          picture: p.picture,
        });
      saveProfile({
        ...saved,
        email: user.email || '',
        phone: user.phoneNumber || '',
      });
      pendingEmailChange = '';
      sessionStorage.removeItem('cs-pending-email-change');
      showToast(L('تم تأكيد البريد الجديد وحفظه في ملفك.', 'Your new email is verified and saved.'));
      render();
    } catch (error) {
      emailStatus.textContent =
        error.message || L('لم نعثر على تأكيد للبريد الجديد.', 'The new email has not been verified yet.');
    } finally {
      button.disabled = false;
    }
  });
  const updatePhoneButton = () => {
    if (!phoneButton) return;
    const valid = !!normalizedPhone() && normalizedPhone() !== profile().phone;
    phoneButton.hidden = !valid;
    phoneButton.disabled = !valid;
  };
  phoneInput?.addEventListener('input', updatePhoneButton);
  phoneCountry?.addEventListener('change', updatePhoneButton);
  phoneButton?.addEventListener('click', async () => {
    const phone = normalizedPhone();
    if (!phone) return;
    phoneButton.disabled = true;
    phoneStatus.textContent = '';
    try {
      const auth = await import('/firebase-auth.js');
      await auth.checkContactAvailability({ phone });
      phoneVerification = await auth.startPhoneUpdate(
        phone,
        document.querySelector('#firebase-phone-update-recaptcha'),
      );
      document.querySelector('#phone-change-code-area').hidden = false;
      phoneInput.readOnly = true;
      phoneCountry.disabled = true;
      phoneStatus.textContent = L(
        'أرسلنا كود SMS. أدخله لتأكيد الرقم.',
        'An SMS code was sent. Enter it to verify the number.',
      );
    } catch (error) {
      phoneStatus.textContent =
        error.status === 409 || /already|in use|exists/i.test(error.message)
          ? L('رقم الهاتف مسجل بالفعل لحساب آخر.', 'That phone number is already linked to another account.')
          : error.message;
      phoneButton.disabled = false;
    }
  });
  document.querySelector('#confirm-phone-change')?.addEventListener('click', async (event) => {
    const button = event.currentTarget,
      code = document.querySelector('#phone-change-code').value.trim();
    button.disabled = true;
    try {
      if (!phoneVerification) throw Error(L('اطلب كود التحقق أولًا.', 'Request the code first.'));
      const auth = await import('/firebase-auth.js'),
        user = await auth.finishPhoneUpdate(phoneVerification.verificationId, code),
        p = profile(),
        saved = await auth.persistProfile({
          name: p.name,
          firstName: p.firstName || '',
          fatherName: p.fatherName || '',
          lastName: p.lastName || '',
          gender: p.gender,
          picture: p.picture,
        });
      saveProfile({
        ...saved,
        email: user.email || '',
        phone: user.phoneNumber || '',
      });
      showToast(L('تم تأكيد رقم الهاتف وحفظه في ملفك.', 'Your phone number is verified and saved.'));
      render();
    } catch (error) {
      phoneStatus.textContent = /already|in use|exists/i.test(error.message)
        ? L('رقم الهاتف مسجل بالفعل لحساب آخر.', 'That phone number is already linked to another account.')
        : error.message;
      button.disabled = false;
    }
  });
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const error = form.querySelector('.form-error'),
      button = form.querySelector('[type="submit"]'),
      fd = new FormData(form),
      firstName = String(fd.get('firstName') || '').trim(),
      fatherName = String(fd.get('fatherName') || '').trim(),
      lastName = String(fd.get('lastName') || '').trim(),
      payload = {
        name: [firstName, fatherName, lastName].filter(Boolean).join(' '),
        firstName,
        fatherName,
        lastName,
        gender: String(fd.get('gender') || ''),
        picture: String(fd.get('picture') || ''),
      };
    if (!firstName || !fatherName || !lastName || !['male', 'female', 'other'].includes(payload.gender)) {
      error.textContent = t('invalidProfile');
      return;
    }
    error.textContent = '';
    button.disabled = true;
    button.classList.add('is-loading');
    try {
      const auth = await import('/firebase-auth.js'),
        saved = await auth.persistProfile(payload),
        user = await auth.refreshCurrentUser();
      saveProfile({
        ...saved,
        email: user.email || saved.email || '',
        phone: user.phoneNumber || saved.phone || '',
      });
      render();
      showToast(L('تم حفظ التعديلات.', 'Your changes are saved.'));
    } catch (err) {
      error.textContent = err.message || t('updateError');
      button.disabled = false;
      button.classList.remove('is-loading');
    }
  });
}

export { fileAsDataUrl, profilePage, wireAvatarPicker, wireProfile };
