import { inbox, paintInbox } from '/site/shell.js';
import { lang } from '/site/state.js';
import { esc, fmt, icon } from '/site/ui.js';

function messageStamp(m) {
  return m.createdAt?.seconds || m.createdAt?._seconds
    ? new Date((m.createdAt.seconds || m.createdAt._seconds) * 1000).toLocaleString(
        lang === 'ar' ? 'ar-EG' : 'en-US',
        {
          dateStyle: 'medium',
          timeStyle: 'short',
        },
      )
    : '';
}
function messageCard(m, compact = false) {
  const mine = m.sender === 'user',
    L = (ar, en) => (lang === 'ar' ? ar : en),
    who = mine ? L('أنت', 'You') : L('إدارة الموقع', 'Site team');
  if (compact)
    return `<article class="mailbox-message compact ${!mine && !m.readAt ? 'unread' : ''}"><div class="mailbox-message-head"><strong>${esc(m.subject || who)}</strong><time>${esc(messageStamp(m))}</time></div><p>${esc(String(m.message || '').slice(0, 140))}</p></article>`;
  return `<div class="chat-bubble ${mine ? 'mine' : 'theirs'} ${!mine && !m.readAt ? 'unread' : ''}">${m.subject ? `<strong>${esc(m.subject)}</strong>` : ''}<p>${esc(m.message || '')}</p><time>${esc(messageStamp(m))}</time></div>`;
}
// Conversation starters shown above the message box. They appear at the start of a conversation and
// again once it has been quiet for 15 minutes, with a fresh set for every quarter hour.
const QUIET_MS = 15 * 60_000;
const starters = [
  ['فين ألاقي ملفات محاضرات المادة؟', 'Where can I find the lecture files for a course?'],
  ['لينك جروب مش شغال، ممكن تبعته تاني؟', 'A group link is broken, could you resend it?'],
  ['عايز أنضم لجروب السكشن بتاعي', 'I want to join my section group'],
  ['عندي مشكلة في تسجيل الدخول', 'I have a problem signing in'],
  ['عندي اقتراح لتطوير الموقع', 'I have an idea to improve the site'],
  ['فيه ملف ناقص من المحاضرات', 'A lecture file is missing'],
  ['إمتى بتنزل المحاضرات الجديدة؟', 'When are new lectures added?'],
  ['ممكن ترجمة أو ملخص لمحاضرة معينة؟', 'Could I get a translation or summary of a lecture?'],
  ['عايز أعدّل بيانات حسابي', 'I want to change my account details'],
  ['فين جدول الامتحانات؟', 'Where is the exam schedule?'],
  ['مين أكلمه في الإرشاد الأكاديمي؟', 'Who do I contact for academic advising?'],
  ['الخريطة الذهنية للكتاب مش واضحة', 'The book mind map is unclear'],
  ['عايز أشارك ملفات مع الدفعة', 'I want to share files with my class'],
  ['فيه فيديو مش بيشتغل', 'A video will not play'],
  ['شكرًا على الموقع 🌟', 'Thanks for the site 🌟'],
  ['ممكن تضيف مادة جديدة؟', 'Could you add a new course?'],
];
let lastChatAt = 0,
  shownStarters = '';
function renderSuggestions() {
  const box = document.querySelector('#chat-suggest');
  if (!box) return;
  const quiet = Date.now() - lastChatAt > QUIET_MS;
  box.hidden = !quiet;
  if (!quiet) return;
  // The quarter hour picks the set, so it changes every 15 minutes and stays put in between.
  const slot = Math.floor(Date.now() / QUIET_MS),
    picks = [0, 1, 2, 3].map((i) => starters[(slot * 5 + i * 4) % starters.length]),
    key = `${slot}-${lang}`;
  if (key === shownStarters) return;
  shownStarters = key;
  box.innerHTML = `<span class="chat-suggest-label">${icon('spark')} ${lang === 'ar' ? 'تقدر تبدأ بـ' : 'You could start with'}</span>${picks
    .map(
      ([ar, en], i) =>
        `<button type="button" class="suggest-chip" style="--i:${i}">${esc(lang === 'ar' ? ar : en)}</button>`,
    )
    .join('')}`;
  box.querySelectorAll('.suggest-chip').forEach(
    (chip) =>
      (chip.onclick = () => {
        const field = document.querySelector('#chat-compose textarea');
        if (!field) return;
        field.value = chip.textContent;
        field.dispatchEvent(new Event('input'));
        field.focus();
      }),
  );
}
let mailboxSeen = 0;
async function loadMailbox({ quiet = false } = {}) {
  const list = document.querySelector('#mailbox-list'),
    preview = document.querySelector('#inbox-preview'),
    L = (ar, en) => (lang === 'ar' ? ar : en);
  if (!list && !preview) return;
  if (list && !quiet)
    list.innerHTML = `<p class="mailbox-loading">${L('جارٍ تحميل الرسائل…', 'Loading messages…')}</p>`;
  try {
    const auth = await import('/firebase-auth.js'),
      messages = await auth.loadMessages(),
      unread = messages.filter((m) => m.sender !== 'user' && !m.readAt);
    const empty = `<div class="empty-inbox">${icon('mail')}<p>${L('مفيش رسائل لسه. ابعت أي سؤال أو مشكلة للإدارة من هنا.', 'No messages yet. Send the site team a question or a problem from here.')}</p></div>`;
    const badge = document.querySelector('#unread-badge');
    if (badge) {
      badge.hidden = !unread.length;
      badge.textContent = fmt(unread.length);
    }
    if (preview)
      preview.innerHTML = messages.length
        ? messages
            .slice(0, 3)
            .map((m) => messageCard(m, true))
            .join('')
        : empty;
    if (!list || !document.body.contains(list)) return;
    // The server returns newest first; a conversation reads oldest first.
    const thread = [...messages].reverse();
    list.innerHTML = thread.length ? thread.map((m) => messageCard(m)).join('') : empty;
    if (thread.length !== mailboxSeen) list.scrollTop = list.scrollHeight;
    mailboxSeen = thread.length;
    lastChatAt = Math.max(
      0,
      ...thread.map((m) => (m.createdAt?.seconds || m.createdAt?._seconds || 0) * 1000),
    );
    renderSuggestions();
    // Opening the conversation counts as reading it.
    const panelOpen = !list.closest('[role="tabpanel"]')?.hidden;
    if (panelOpen && unread.length) {
      Promise.all(unread.map((m) => auth.markMessageRead(m.id)))
        .then(() => {
          if (badge) badge.hidden = true;
          inbox.messages.forEach((m) => {
            if (m.sender !== 'user') m.readAt ||= true;
          });
          inbox.unread = 0;
          paintInbox();
        })
        .catch(() => {});
    }
  } catch (error) {
    console.error('Inbox load failed:', error);
    const failed = `<p class="mailbox-loading">${L('تعذر تحميل الرسائل دلوقتي. جرّب تاني بعد شوية.', 'Could not load messages right now. Try again shortly.')}</p>`;
    if (list && !quiet) list.innerHTML = failed;
    if (preview) preview.innerHTML = failed;
  }
}
function wireChat() {
  const form = document.querySelector('#chat-compose');
  if (!form) return;
  const box = form.elements.message,
    error = document.querySelector('#chat-error'),
    button = form.querySelector('button'),
    grow = () => {
      box.style.height = 'auto';
      box.style.height = `${Math.min(box.scrollHeight, 160)}px`;
    };
  box.addEventListener('input', grow);
  box.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && matchMedia('(pointer: fine)').matches) {
      e.preventDefault();
      form.requestSubmit();
    }
  });
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const text = box.value.trim();
    if (!text) return;
    button.disabled = true;
    error.textContent = '';
    try {
      const auth = await import('/firebase-auth.js');
      await auth.sendMessage(text);
      box.value = '';
      grow();
      await loadMailbox({ quiet: true });
    } catch (err) {
      error.textContent = err.message;
    } finally {
      button.disabled = false;
      box.focus();
    }
  });
}
export function setMailboxSeen(value) {
  mailboxSeen = value;
}

export { loadMailbox, messageStamp, renderSuggestions, wireChat };
