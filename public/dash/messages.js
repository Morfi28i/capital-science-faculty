import { dhikrStrip } from '/adhkar.js';
import {
  app,
  esc,
  gmailResult,
  labels,
  livePill,
  onLive,
  req,
  setGmailResult,
  setThreadFromLink,
  startLive,
  threadFromLink,
  toast,
} from '/dash/core.js';
import { drawGmail, gmailResults } from '/dash/gmail.js';

import { sidebar, wireShell } from '/dash/shell.js';

function chatTime(m) {
  const s = m?.seconds || m?._seconds;
  return s
    ? new Date(s * 1000).toLocaleString('ar-EG', {
        dateStyle: 'medium',
        timeStyle: 'short',
      })
    : '';
}
let openThread = threadFromLink || null;
setThreadFromLink(null);
async function messagesDashboard() {
  app.innerHTML = `<div class="admin-layout">${sidebar()}<main class="admin-main">${dhikrStrip()}<div class="admin-head"><div><span class="section-index">MESSAGES</span><h1>${labels.messages}</h1></div>${livePill}<a class="button ghost" href="/" target="_blank" rel="noopener">عرض الموقع</a><button class="button" id="logout">تسجيل الخروج</button></div><section class="admin-box admin-chat"><div class="admin-threads"><div class="admin-toolbar"><h2>المحادثات</h2><button class="button ghost" id="refresh-threads" type="button">تحديث</button></div><div id="thread-list" class="thread-list"><p class="admin-muted">جارٍ التحميل…</p></div></div><div class="admin-conversation" id="conversation"><p class="admin-muted conversation-empty">اختار محادثة من القايمة عشان تقراها وترد.</p></div></section><section class="admin-box" id="gmail-box"><h2>إيميل الموقع</h2><p class="admin-muted">جارٍ التحميل…</p></section><section class="admin-box"><h2>رسالة جديدة</h2><p>الرسالة بتوصل جوه الموقع في صفحة الطالب، والطالب يقدر يرد عليها. لو الإيميل متوصل بتتبعت كمان على إيميله.</p><form class="admin-form" id="email-form"><label>نوع الإرسال<select name="mode"><option value="private">شخص محدد</option><option value="all">كل المستخدمين</option></select></label><label>المستلم: ID أو بريد أو هاتف<input name="target" placeholder="معرّف الحساب أو البريد أو +20…" dir="ltr"></label><label class="wide">عنوان الرسالة<input name="subject" maxlength="180" required></label><label class="wide">نص الرسالة<textarea name="message" maxlength="10000" rows="5" required></textarea></label><div class="admin-form-actions"><button class="button primary">إرسال الرسالة</button></div></form><div class="admin-toolbar"><input id="user-search" type="search" placeholder="ابحث عن حساب بالاسم أو ID أو البريد أو الهاتف"><button class="button ghost" id="load-users">بحث</button></div><div class="admin-list" id="user-results"></div></section></main></div>`;
  wireShell();
  startLive();
  drawGmail();
  if (gmailResult && gmailResults[gmailResult]) {
    toast(gmailResults[gmailResult]);
    document.querySelector('#gmail-box').scrollIntoView({ block: 'center' });
    setGmailResult(null);
  }
  const threadList = document.querySelector('#thread-list'),
    conversation = document.querySelector('#conversation');
  let shownThreads = '';
  async function loadThreads() {
    try {
      const { threads } = await req('/api/admin/threads');
      // Redraw only when something changed, so the list does not flicker on every live check.
      const html =
        threads
          .map(
            (t) =>
              `<button type="button" class="thread-row ${t.thread.adminUnread ? 'unread' : ''} ${openThread === t.id ? 'active' : ''}" data-id="${esc(t.id)}"><span class="thread-name">${esc(t.name || 'بدون اسم')}${t.thread.adminUnread ? `<b class="thread-badge">${t.thread.adminUnread}</b>` : ''}</span><small>${t.thread.lastSender === 'user' ? '' : 'أنت: '}${esc(t.thread.preview || '')}</small><time>${esc(chatTime(t.thread.lastAt))}</time></button>`,
          )
          .join('') || '<p class="admin-muted">مفيش محادثات لسه.</p>';
      if (html === shownThreads) return;
      shownThreads = html;
      threadList.innerHTML = html;
      threadList
        .querySelectorAll('.thread-row')
        .forEach((b) => (b.onclick = () => openConversation(b.dataset.id)));
    } catch (error) {
      threadList.innerHTML = `<p class="admin-muted">${esc(error.message)}</p>`;
    }
  }
  async function openConversation(id, quiet = false) {
    openThread = id;
    threadList
      .querySelectorAll('.thread-row')
      .forEach((b) => b.classList.toggle('active', b.dataset.id === id));
    if (!quiet) conversation.innerHTML = '<p class="admin-muted conversation-empty">جارٍ التحميل…</p>';
    try {
      const { user, messages } = await req(`/api/admin/threads/${encodeURIComponent(id)}`);
      if (openThread !== id) return;
      const bubbles =
        messages
          .map(
            (m) =>
              `<div class="admin-bubble ${m.sender === 'user' ? 'theirs' : 'mine'}">${m.subject ? `<strong>${esc(m.subject)}</strong>` : ''}<p>${esc(m.message || '')}</p><time>${esc(chatTime(m.createdAt))}${m.sender === 'admin' ? (m.readAt ? ' · اتقرت ✓✓' : ' · اتبعتت ✓') : ''}</time></div>`,
          )
          .join('') || '<p class="admin-muted conversation-empty">مفيش رسايل.</p>';
      // A live refresh of the open conversation only swaps the messages, so a reply being typed stays.
      const shown = document.querySelector('#conversation-thread');
      if (quiet && shown && conversation.dataset.id === id) {
        if (shown.dataset.html !== bubbles) {
          const nearEnd = shown.scrollHeight - shown.scrollTop - shown.clientHeight < 120;
          shown.innerHTML = bubbles;
          shown.dataset.html = bubbles;
          if (nearEnd) shown.scrollTo({ top: shown.scrollHeight, behavior: 'smooth' });
        }
        return;
      }
      conversation.dataset.id = id;
      conversation.innerHTML = `<div class="conversation-head"><b>${esc(user.name || 'بدون اسم')}</b><small dir="ltr">${esc(user.contact || user.id)}</small>${livePill}</div><div class="conversation-thread" id="conversation-thread">${bubbles}</div><form class="conversation-reply" id="reply-form"><textarea name="message" rows="2" maxlength="10000" required placeholder="اكتب ردك…"></textarea><button class="button primary">رد</button></form>`;
      const thread = document.querySelector('#conversation-thread');
      thread.dataset.html = bubbles;
      thread.scrollTop = thread.scrollHeight;
      const form = document.querySelector('#reply-form');
      form.elements.message.onkeydown = (e) => {
        if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) form.requestSubmit();
      };
      form.onsubmit = async (e) => {
        e.preventDefault();
        const button = form.querySelector('button'),
          message = form.elements.message.value.trim();
        if (!message) return;
        button.disabled = true;
        try {
          await req(`/api/admin/threads/${encodeURIComponent(id)}`, {
            method: 'POST',
            body: JSON.stringify({ message }),
          });
          form.elements.message.value = '';
          button.disabled = false;
          await openConversation(id, true);
          loadThreads();
          form.elements.message.focus();
        } catch (error) {
          toast(error.message);
          button.disabled = false;
        }
      };
      loadThreads();
    } catch (error) {
      conversation.innerHTML = `<p class="admin-muted conversation-empty">${esc(error.message)}</p>`;
    }
  }
  document.querySelector('#refresh-threads').onclick = () => {
    loadThreads();
    if (openThread) openConversation(openThread, true);
  };
  loadThreads();
  if (openThread) openConversation(openThread);
  onLive({
    threads: () => {
      loadThreads();
      if (openThread) openConversation(openThread, true);
    },
  });
  const emailForm = document.querySelector('#email-form'),
    target = emailForm.elements.target;
  emailForm.elements.mode.onchange = (e) => {
    target.disabled = e.target.value === 'all';
  };
  emailForm.onsubmit = async (e) => {
    e.preventDefault();
    const data = Object.fromEntries(new FormData(emailForm));
    let question = `إرسال الرسالة إلى ${data.target || 'المستلم المحدد'}؟`;
    if (data.mode === 'all') {
      try {
        const audience = await req('/api/admin/audience');
        question = `سيتم الإرسال إلى ${Math.min(audience.profiles, audience.broadcastLimit)} حساب (الحد الأقصى ${audience.broadcastLimit}). متابعة؟`;
      } catch {
        question = 'إرسال الرسالة إلى كل المستخدمين؟';
      }
    }
    if (!confirm(question)) return;
    const button = emailForm.querySelector('button');
    button.disabled = true;
    try {
      const result = await req('/api/admin/email', {
        method: 'POST',
        body: JSON.stringify(data),
      });
      toast(
        result.emailEnabled
          ? `وصلت جوه الموقع لـ ${result.inAppDelivered} حساب، والإيميل وصل لـ ${result.emailSent}${result.emailFailed ? `، وفشل لـ ${result.emailFailed}` : ''}.`
          : `وصلت جوه الموقع لـ ${result.inAppDelivered} حساب.`,
      );
      emailForm.reset();
      target.disabled = false;
      loadThreads();
    } catch (error) {
      toast(error.message);
    } finally {
      button.disabled = false;
    }
  };
  const searchUsers = async () => {
    const results = document.querySelector('#user-results');
    results.innerHTML = '<p class="admin-muted">جارٍ البحث…</p>';
    try {
      const result = await req(
        `/api/admin/users?q=${encodeURIComponent(document.querySelector('#user-search').value)}`,
      );
      results.innerHTML =
        `<p class="admin-muted">${result.matched} نتيجة من ${result.total} حساب${result.matched > result.users.length ? ` · يظهر أول ${result.users.length}` : ''}</p>` +
        (result.users
          .map(
            (u) =>
              `<div class="admin-row"><span>${esc(u.name || '—')}<small>${esc(u.id)} · ${esc(u.email || u.phone || 'بدون وسيلة تواصل')}</small></span><span class="row-actions"><button type="button" class="open-chat" data-id="${esc(u.id)}">محادثة</button><button type="button" class="target-user" data-id="${esc(u.id)}">رسالة بعنوان</button></span></div>`,
          )
          .join('') || '<p class="admin-muted">لا توجد حسابات مطابقة.</p>');
      results.querySelectorAll('.open-chat').forEach(
        (b) =>
          (b.onclick = () => {
            openConversation(b.dataset.id);
            document.querySelector('.admin-chat').scrollIntoView({ behavior: 'smooth', block: 'start' });
          }),
      );
      results.querySelectorAll('.target-user').forEach(
        (b) =>
          (b.onclick = () => {
            emailForm.elements.mode.value = 'private';
            target.disabled = false;
            target.value = b.dataset.id;
            emailForm.elements.subject.focus();
          }),
      );
    } catch (error) {
      results.innerHTML = `<p class="admin-muted">${esc(error.message)}</p>`;
    }
  };
  document.querySelector('#load-users').onclick = searchUsers;
  document.querySelector('#user-search').onkeydown = (e) => {
    if (e.key === 'Enter') searchUsers();
  };
}

export { messagesDashboard };
