import crypto from 'node:crypto';
import { mailConfigured, sendSlidesReady } from '../../mail.js';
import { FieldValue } from 'firebase-admin/firestore';

// ---------- Telling the student, on the channels they agreed to ----------
// Push uses the standard Web Push protocol with no payload, so it needs a signed token and no outside account.
// The keys are made once and kept with the site's other server-only secrets.
async function pushKeys(db) {
  const ref = db.collection('syncSecrets').doc('webpush');
  const snap = await ref.get();
  if (snap.exists) return snap.data();
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
  const jwk = publicKey.export({ format: 'jwk' });
  const keys = {
    publicKey: Buffer.concat([
      Buffer.from([4]),
      Buffer.from(jwk.x, 'base64url'),
      Buffer.from(jwk.y, 'base64url'),
    ]).toString('base64url'),
    privatePem: privateKey.export({ type: 'pkcs8', format: 'pem' }),
  };
  await ref.set(keys);
  return keys;
}
function pushToken(endpoint, keys) {
  const part = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
  const body = `${part({ typ: 'JWT', alg: 'ES256' })}.${part({ aud: new URL(endpoint).origin, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: 'https://capital-science-faculty.vercel.app' })}`;
  const signature = crypto
    .sign('sha256', Buffer.from(body), { key: keys.privatePem, dsaEncoding: 'ieee-p1363' })
    .toString('base64url');
  return `${body}.${signature}`;
}
async function sendPushes(db, ref, snap) {
  const subs = snap.get('slidesPush') || [];
  if (!subs.length) return;
  const keys = await pushKeys(db);
  const alive = [];
  for (const endpoint of subs) {
    const r = await fetch(endpoint, {
      method: 'POST',
      headers: {
        TTL: '86400',
        Urgency: 'normal',
        'Content-Length': '0',
        Authorization: `vapid t=${pushToken(endpoint, keys)}, k=${keys.publicKey}`,
      },
      signal: AbortSignal.timeout(15_000),
    }).catch(() => null);
    // 404 and 410 mean the device ended this subscription.
    if (!r || ![404, 410].includes(r.status)) alive.push(endpoint);
    if (r && !r.ok && ![404, 410].includes(r.status)) console.error('[slides push]', r.status);
  }
  if (alive.length !== subs.length) await ref.update({ slidesPush: alive });
}
// While a student is looking at the page it asks about the job every few seconds and says so. If they are still
// there when it ends, they see the result on screen, so no notice goes out on any channel.
const lookingAt = new Map();
const LOOKING_MS = 15_000;
// A failed notice must never disturb the slides themselves.
async function notifyStudent(db, data, title, failed) {
  try {
    if (Date.now() - (lookingAt.get(data.uid) || 0) < LOOKING_MS) return;
    const ref = db.collection('users').doc(data.uid);
    const snap = await ref.get();
    const wants = snap.get('slidesNotify') || {};
    if (wants.bell) {
      const text = failed
        ? `السلايدز بتاعة «${title}» ما اتعملتش. جرّب تاني.`
        : `سلايدز «${title}» جاهزة. افتحها من «لخصها تجيب عرقها».`;
      await ref.collection('messages').add({
        subject: '',
        message: text,
        from: 'لخصها تجيب عرقها',
        sender: 'admin',
        slides: true,
        readAt: null,
        createdAt: FieldValue.serverTimestamp(),
      });
    }
    const email = snap.get('slidesEmail') || snap.get('email');
    if (wants.email && email && mailConfigured()) await sendSlidesReady(email, title, failed);
    if (wants.push) await sendPushes(db, ref, snap);
  } catch (error) {
    console.error('[slides notify]', error.message);
  }
}

export { lookingAt, notifyStudent, pushKeys };
