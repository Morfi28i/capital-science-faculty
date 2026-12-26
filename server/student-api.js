import { FieldValue } from 'firebase-admin/firestore';
import { mailConfigured, sendAuthEmail, sendMessageNotice } from '../mail.js';
import { handleStudentSlides } from './slides/student.js';

import {
  NEW_SITE,
  authMailRate,
  body,
  bump,
  json,
  linkOrigin,
  profileRate,
  sameOrigin,
  withinRate,
} from './core.js';
import { firebase, firebaseConfigured, verifiedFirebaseUser } from './firebase.js';
import { messageAllowed, senderOf, threadUpdate } from './messages.js';
import { PROFILE_NOTICE_TO, emailNotificationsEnabled, photoFrom, sendRegistrationEmail } from './notify.js';

export async function studentRoutes(req, res, url) {
  // The big lecture PDF skips the Vercel proxy and goes straight to this server, so this one route allows that origin.
  if (url.pathname === '/api/firebase/slides/upload') {
    const origin = String(req.headers.origin || '');
    if (origin === NEW_SITE) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Vary', 'Origin');
    }
    if (req.method === 'OPTIONS') {
      res.writeHead(204, {
        'Access-Control-Allow-Methods': 'POST',
        'Access-Control-Allow-Headers': 'Authorization, Content-Type',
        'Access-Control-Max-Age': '600',
      });
      return res.end();
    }
    if (!sameOrigin(req)) return json(res, 403, { error: 'Cross-site request blocked.' });
  }
  if (url.pathname.startsWith('/api/firebase/')) {
    if (!firebaseConfigured())
      return json(res, 503, {
        error: 'Firebase is not configured. Connect the Firebase web app and Admin SDK credentials.',
      });
    try {
      const decoded = await verifiedFirebaseUser(req),
        { db } = firebase(),
        ref = db.collection('users').doc(decoded.uid);
      if (
        url.pathname.startsWith('/api/firebase/slides/') &&
        (await handleStudentSlides(req, res, url, { db, decoded, ref, json, body }))
      )
        return;
      if (req.method === 'GET' && url.pathname === '/api/firebase/profile') {
        const snap = await ref.get();
        return json(res, 200, { profile: snap.exists ? snap.data() : null });
      }
      // Changing the account email: the confirmation link goes to the new address in the branded design.
      if (req.method === 'POST' && url.pathname === '/api/firebase/email-change') {
        if (!mailConfigured())
          return json(res, 503, { code: 'mail-off', error: 'Branded email is not configured.' });
        const d = await body(req, 4000),
          newEmail = String(d.newEmail || '')
            .trim()
            .toLowerCase();
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(newEmail))
          return json(res, 400, { error: 'اكتب بريد إلكتروني صحيح.' });
        if (!withinRate(authMailRate, decoded.uid, 5))
          return json(res, 429, { error: 'طلبات كتير في وقت قصير. استنى شوية وجرّب تاني.' });
        const { auth } = firebase(),
          user = await auth.getUser(decoded.uid);
        if (!user.email) return json(res, 400, { error: 'الحساب ده مالوش بريد حالي.' });
        try {
          await auth.getUserByEmail(newEmail);
          return json(res, 409, { error: 'البريد ده مستخدم في حساب تاني.' });
        } catch (error) {
          if (error.code !== 'auth/user-not-found') throw error;
        }
        const link = await auth.generateVerifyAndChangeEmailLink(user.email, newEmail, {
          url: `${linkOrigin(req)}/profile`,
        });
        await sendAuthEmail('verify', newEmail, link);
        return json(res, 200, { ok: true });
      }
      if (req.method === 'GET' && url.pathname === '/api/firebase/messages') {
        const snap = await ref.collection('messages').orderBy('createdAt', 'desc').limit(150).get();
        return json(res, 200, {
          messages: snap.docs.map((x) => ({
            id: x.id,
            ...x.data(),
            sender: senderOf(x.data()),
          })),
        });
      }
      if (req.method === 'POST' && url.pathname === '/api/firebase/messages') {
        const d = await body(req, 20_000),
          text = String(d.message || '').trim();
        if (!text) return json(res, 400, { error: 'اكتب الرسالة الأول.' });
        if (text.length > 2000) return json(res, 400, { error: 'الرسالة طويلة. الحد 2000 حرف.' });
        const profile = await ref.get();
        if (!profile.exists) return json(res, 403, { error: 'كمّل ملفك الشخصي الأول.' });
        if (!messageAllowed(decoded.uid))
          return json(res, 429, {
            error: 'بعت رسايل كتير في وقت قصير. استنى شوية وجرّب تاني.',
          });
        const doc = await ref.collection('messages').add({
          subject: '',
          message: text,
          from: String(profile.data().name || '').slice(0, 160),
          sender: 'user',
          createdAt: FieldValue.serverTimestamp(),
          readAt: FieldValue.serverTimestamp(),
          adminReadAt: null,
        });
        await ref.set(threadUpdate('user', text), { merge: true });
        bump('threads', decoded.uid);
        // The owner gets the message by email too; the student's reply never waits on it.
        if (mailConfigured() && emailNotificationsEnabled()) {
          const data = profile.data();
          sendMessageNotice(PROFILE_NOTICE_TO, { ...data, id: decoded.uid }, text, {
            photo: photoFrom(data.picture),
            count: Number(data.thread?.adminUnread || 0) + 1,
          }).catch((error) => console.error('Message notice email failed:', error.message));
        }
        return json(res, 200, { ok: true, id: doc.id });
      }
      const readMessage = url.pathname.match(/^\/api\/firebase\/messages\/([A-Za-z0-9_-]+)\/read$/);
      if (req.method === 'POST' && readMessage) {
        const message = ref.collection('messages').doc(readMessage[1]);
        if (!(await message.get()).exists) return json(res, 404, { error: 'الرسالة مش موجودة.' });
        await message.update({ readAt: FieldValue.serverTimestamp() });
        bump('threads', decoded.uid);
        return json(res, 200, { ok: true });
      }
      if (
        (req.method === 'POST' &&
          ['/api/firebase/register', '/api/firebase/profile'].includes(url.pathname)) ||
        (req.method === 'PUT' && url.pathname === '/api/firebase/profile')
      ) {
        if (!decoded.email_verified && !decoded.phone_number)
          return json(res, 403, {
            error: 'Verify your email or phone before saving a profile.',
          });
        if (!withinRate(profileRate, decoded.uid, 20))
          return json(res, 429, { error: 'حفظت بياناتك كتير في وقت قصير. استنى شوية وجرّب تاني.' });
        const d = await body(req, 5_000_000);
        if (!String(d.name || '').trim() || !['male', 'female', 'other'].includes(d.gender))
          return json(res, 400, {
            error: 'Please complete your name and gender.',
          });
        const picture = String(d.picture || '').slice(0, 700_000);
        if (
          picture &&
          !(
            /^\/avatars\/(art|sci)-(0[1-9]|10)\.svg$/.test(picture) ||
            /^data:image\/(png|jpeg|webp);base64,/.test(picture) ||
            /^https:\/\//.test(picture)
          )
        )
          return json(res, 400, { error: 'Unsupported profile image.' });
        const before = await ref.get(),
          profile = {
            id: decoded.uid,
            name: String(d.name).trim().slice(0, 160),
            firstName: String(d.firstName || '')
              .trim()
              .slice(0, 60),
            fatherName: String(d.fatherName || '')
              .trim()
              .slice(0, 60),
            lastName: String(d.lastName || '')
              .trim()
              .slice(0, 60),
            gender: d.gender,
            email: decoded.email || null,
            phone: decoded.phone_number || null,
            picture,
            providers: decoded.firebase?.sign_in_provider ? [decoded.firebase.sign_in_provider] : [],
            createdAt: before.exists ? before.get('createdAt') : FieldValue.serverTimestamp(),
            updatedAt: FieldValue.serverTimestamp(),
          };
        const changedFields = before.exists
          ? ['name', 'firstName', 'fatherName', 'lastName', 'gender', 'email', 'phone', 'picture'].filter(
              (key) => String(before.get(key) || '') !== String(profile[key] || ''),
            )
          : [];
        await ref.set(profile, { merge: true });
        let emailSent = false;
        if ((!before.exists || changedFields.length) && emailNotificationsEnabled()) {
          try {
            const photoAttachment = photoFrom(profile.picture);
            await sendRegistrationEmail(profile, before.exists, photoAttachment, changedFields);
            emailSent = true;
          } catch (error) {
            console.error('Profile notification email failed:', error.message);
          }
        }
        return json(res, before.exists ? 200 : 201, {
          ok: true,
          emailSent,
          profile: { ...profile, createdAt: undefined, updatedAt: undefined },
        });
      }
    } catch (error) {
      if (!error.status)
        console.error('Firebase request failed:', url.pathname, error.code || '', error.message);
      const sessionEnded =
        /^auth\/(id-token-(revoked|expired)|user-disabled|user-not-found|argument-error)$/.test(
          error.code || '',
        );
      return json(res, error.status || (sessionEnded ? 401 : 500), {
        error: error.status
          ? error.message
          : sessionEnded
            ? 'جلسة الدخول انتهت. سجّل دخولك تاني وكمّل.'
            : 'حصلت مشكلة في الحفظ. جرّب تاني بعد شوية.',
      });
    }
  }
  if (req.method === 'POST' && ['/api/register', '/api/profile/update'].includes(url.pathname)) {
    return json(res, 503, {
      error: 'Verified registration is available only through Firebase Auth.',
    });
  }
}
