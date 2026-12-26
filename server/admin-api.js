import crypto from 'node:crypto';

import { FieldValue } from 'firebase-admin/firestore';
import { checkSlideRoutes, saveSlidesConfig, slidesAdminStatus } from './slides/admin.js';
import { runSlideQueue } from './slides/queue.js';

import { cleanContentItem, listCopies, readDB, restoreCopy, safeUrl, saveDB } from './content.js';
import { body, bump, json, strictSameOrigin } from './core.js';
import { audit, firebase, firebaseConfigured } from './firebase.js';
import { senderOf, threadUpdate } from './messages.js';
import { emailNotificationsEnabled, sendManagedEmail } from './notify.js';

export async function adminRoutes(req, res, url) {
  if (!url.pathname.startsWith('/api/admin/')) return;
  if (req.method === 'GET' && url.pathname === '/api/admin/users') {
    if (!firebaseConfigured())
      return json(res, 503, {
        error: 'Firebase must be configured before accounts can be managed.',
      });
    const query = (url.searchParams.get('q') || '').trim().toLocaleLowerCase(),
      { auth, db } = firebase(),
      accounts = [];
    // listUsers returns at most 1,000 accounts per page; follow the page token so search covers everyone.
    let pageToken;
    do {
      const page = await auth.listUsers(1000, pageToken);
      accounts.push(...page.users);
      pageToken = page.pageToken;
    } while (pageToken && accounts.length < 20_000);
    const profiles = await db.collection('users').get();
    const byId = new Map(profiles.docs.map((x) => [x.id, x.data()]));
    const matches = accounts
      .map((u) => {
        const p = byId.get(u.uid) || {};
        return {
          id: u.uid,
          name: p.name || u.displayName || '',
          email: u.email || '',
          phone: u.phoneNumber || '',
          gender: p.gender || '',
          picture: p.picture || '',
          createdAt: u.metadata.creationTime || '',
        };
      })
      .filter(
        (u) =>
          !query ||
          [u.id, u.name, u.email, u.phone].some((v) => String(v).toLocaleLowerCase().includes(query)),
      );
    return json(res, 200, {
      users: matches.slice(0, 200),
      total: accounts.length,
      matched: matches.length,
    });
  }
  if (url.pathname.startsWith('/api/admin/copies')) {
    if (!firebaseConfigured()) return json(res, 503, { error: 'Firebase is not configured.' });
    if (req.method === 'GET' && url.pathname === '/api/admin/copies')
      return json(res, 200, { copies: await listCopies() });
    if (req.method === 'POST' && url.pathname === '/api/admin/copies/restore') {
      if (!strictSameOrigin(req)) return json(res, 403, { error: 'Cross-site request blocked.' });
      const id = String((await body(req, 2000)).id || '');
      if (!/^[\w-]{1,60}$/.test(id) || !(await restoreCopy(id)))
        return json(res, 404, { error: 'النسخة دي مش موجودة.' });
      await audit(req, 'site.restore', { copy: id });
      bump('site');
      return json(res, 200, { ok: true });
    }
    return json(res, 404, { error: 'Not found' });
  }
  if (req.method === 'GET' && url.pathname === '/api/admin/backup') {
    await audit(req, 'site.backup');
    return json(res, 200, { savedAt: new Date().toISOString(), content: await readDB() });
  }
  if (url.pathname === '/api/admin/slides/check' && req.method === 'POST')
    return json(res, 200, { routes: await checkSlideRoutes() });
  if (url.pathname === '/api/admin/slides') {
    if (!firebaseConfigured()) return json(res, 503, { error: 'Firebase is not configured.' });
    const { db } = firebase();
    if (req.method === 'GET') return json(res, 200, await slidesAdminStatus(db));
    if (req.method === 'POST') {
      const config = await saveSlidesConfig(db, await body(req, 4000));
      await audit(req, 'slides.config');
      runSlideQueue(db).catch((e) => console.error('[slides]', e.message));
      return json(res, 200, { config });
    }
  }
  if (req.method === 'GET' && url.pathname === '/api/admin/audience') {
    if (!firebaseConfigured()) return json(res, 503, { error: 'Firebase is not configured.' });
    const count = await firebase().db.collection('users').count().get();
    return json(res, 200, {
      profiles: count.data().count,
      broadcastLimit: 500,
    });
  }
  if (req.method === 'POST' && url.pathname === '/api/admin/email') {
    // In-site delivery never depends on email; email is an extra copy only when Resend is set up.
    if (!firebaseConfigured()) return json(res, 503, { error: 'Firebase لازم يكون متوصل الأول.' });
    const emailEnabled = emailNotificationsEnabled();
    const d = await body(req),
      subject = String(d.subject || '').trim(),
      message = String(d.message || '').trim();
    if (!subject || !message) return json(res, 400, { error: 'اكتب العنوان ونص الرسالة.' });
    const { db } = firebase();
    let targets = [];
    if (d.mode === 'all')
      targets = (await db.collection('users').limit(500).get()).docs.map((x) => ({
        id: x.id,
        ...x.data(),
      }));
    else {
      const target = String(d.target || '').trim();
      if (!target)
        return json(res, 400, {
          error: 'اكتب ID الحساب أو الإيميل أو رقم الموبايل.',
        });
      let snapshot;
      if (target.includes('@'))
        snapshot = await db.collection('users').where('email', '==', target.toLowerCase()).limit(1).get();
      else if (target.startsWith('+'))
        snapshot = await db.collection('users').where('phone', '==', target).limit(1).get();
      else {
        const doc = await db.collection('users').doc(target).get();
        snapshot = { docs: doc.exists ? [doc] : [] };
      }
      targets = snapshot.docs.map((x) => ({ id: x.id, ...x.data() }));
    }
    if (!targets.length) return json(res, 404, { error: 'مفيش حساب بالبيانات دي.' });
    let emailSent = 0,
      emailFailed = 0,
      inAppDelivered = 0;
    for (const target of targets) {
      try {
        await db.collection('users').doc(target.id).collection('messages').add({
          subject,
          message,
          from: 'Morfi',
          sender: 'admin',
          createdAt: FieldValue.serverTimestamp(),
          readAt: null,
        });
        await db
          .collection('users')
          .doc(target.id)
          .set(threadUpdate('admin', `${subject} — ${message}`), {
            merge: true,
          });
        bump('threads', target.id);
        inAppDelivered++;
      } catch {
        continue;
      }
      const address = String(target.email || '')
        .trim()
        .toLowerCase();
      if (emailEnabled && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(address)) {
        try {
          await sendManagedEmail(address, subject, message);
          emailSent++;
        } catch {
          emailFailed++;
        }
      }
    }
    return json(res, 200, {
      ok: true,
      matched: targets.length,
      inAppDelivered,
      emailSent,
      emailFailed,
      emailEnabled,
      limit: d.mode === 'all' ? 500 : 1,
    });
  }
  if (url.pathname === '/api/admin/threads' || url.pathname.startsWith('/api/admin/threads/')) {
    if (req.method !== 'GET' && !strictSameOrigin(req))
      return json(res, 403, { error: 'Cross-site request blocked.' });
    if (!firebaseConfigured()) return json(res, 503, { error: 'Firebase لازم يكون متوصل الأول.' });
    const { db } = firebase();
    if (req.method === 'GET' && url.pathname === '/api/admin/threads') {
      const snap = await db.collection('users').orderBy('thread.lastAt', 'desc').limit(100).get();
      return json(res, 200, {
        threads: snap.docs.map((x) => {
          const p = x.data();
          return {
            id: x.id,
            name: p.name || '',
            picture: String(p.picture || '').startsWith('data:') ? '' : p.picture || '',
            contact: p.email || p.phone || '',
            thread: p.thread || {},
          };
        }),
      });
    }
    const threadMatch = url.pathname.match(/^\/api\/admin\/threads\/([A-Za-z0-9_-]{1,128})$/);
    if (!threadMatch) return json(res, 404, { error: 'Not found' });
    const userRef = db.collection('users').doc(threadMatch[1]),
      user = await userRef.get();
    if (!user.exists) return json(res, 404, { error: 'الحساب ده مش موجود.' });
    if (req.method === 'GET') {
      const snap = await userRef.collection('messages').orderBy('createdAt', 'desc').limit(200).get(),
        messages = snap.docs.map((x) => ({ id: x.id, ...x.data(), sender: senderOf(x.data()) })).reverse();
      const batch = db.batch();
      snap.docs
        .filter((x) => senderOf(x.data()) === 'user' && !x.data().adminReadAt)
        .forEach((x) => batch.update(x.ref, { adminReadAt: FieldValue.serverTimestamp() }));
      batch.set(userRef, { thread: { adminUnread: 0 } }, { merge: true });
      await batch.commit();
      const p = user.data();
      return json(res, 200, {
        user: {
          id: user.id,
          name: p.name || '',
          contact: p.email || p.phone || '',
        },
        messages,
      });
    }
    if (req.method === 'POST') {
      const d = await body(req, 40_000),
        text = String(d.message || '').trim();
      if (!text) return json(res, 400, { error: 'اكتب الرد الأول.' });
      if (text.length > 10_000) return json(res, 400, { error: 'الرد طويل أوي.' });
      await userRef.collection('messages').add({
        subject: '',
        message: text,
        from: 'Morfi',
        sender: 'admin',
        createdAt: FieldValue.serverTimestamp(),
        readAt: null,
      });
      await userRef.set(threadUpdate('admin', text), { merge: true });
      bump('threads', userRef.id);
      return json(res, 200, { ok: true });
    }
    return json(res, 405, { error: 'Method not allowed' });
  }
  const match = url.pathname.match(/^\/api\/admin\/(subjects|lectures|advising|official)(?:\/([^/]+))?$/);
  if (match) {
    const [, key, id] = match,
      db = await readDB();
    db[key] = Array.isArray(db[key]) ? db[key] : [];
    if (req.method === 'GET') return json(res, 200, db[key]);
    if (req.method === 'POST' || req.method === 'PUT') {
      const item = await body(req),
        index = id ? db[key].findIndex((x) => x.id === id) : -1;
      if (id && index < 0) return json(res, 404, { error: 'Not found' });
      const obj = {
        ...cleanContentItem(item, id ? db[key][index] : {}),
        id: id || crypto.randomUUID(),
      };
      if (!obj.title || !obj.url || !safeUrl(obj.url))
        return json(res, 400, {
          error: 'A title and valid http(s) URL are required',
        });
      // Reject a link that another item already uses, but only when the link is new or being changed,
      // so older items that already share a link can still be edited.
      const previousUrl = id ? db[key][index].url : null;
      if (obj.url !== previousUrl && db[key].some((x) => x.id !== obj.id && x.url === obj.url))
        return json(res, 409, {
          error: 'This link already exists in this section.',
        });
      if (id) db[key][index] = obj;
      else db[key].unshift(obj);
      await saveDB(db);
      bump('site');
      return json(res, 200, obj);
    }
    if (req.method === 'DELETE' && id) {
      if (!db[key].some((x) => x.id === id)) return json(res, 404, { error: 'Not found' });
      db[key] = db[key].filter((x) => x.id !== id);
      await saveDB(db);
      bump('site');
      return json(res, 200, { ok: true });
    }
  }
}
