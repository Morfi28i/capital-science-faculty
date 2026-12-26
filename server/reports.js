// "Report a problem" from the site, and the errors pages hit on visitors' devices. Neither keeps an account ID,
// an IP address or a query string; a contact is stored only if the visitor typed one.
import crypto from 'node:crypto';
import { FieldValue } from 'firebase-admin/firestore';
import { body, json, reportRate, strictSameOrigin, visitorAllowed, withinRate } from './core.js';
import { audit, firebase, firebaseConfigured } from './firebase.js';

const reportsRef = () => firebase().db.collection('reports');
const line = (value, max) =>
  String(value ?? '')
    .replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, ' ')
    .trim()
    .slice(0, max);
// Error texts can quote what was on the page, so addresses, phone numbers and long tokens are masked.
export const maskPrivate = (value) =>
  String(value)
    .replace(/[^\s@"'<>()]+@[^\s@"'<>()]+\.[^\s@"'<>()]+/g, '[email]')
    .replace(/\+?\d[\d\s-]{8,}\d/g, '[number]')
    .replace(/[A-Za-z0-9_-]{32,}/g, '[token]')
    .replace(/\?[^\s:)]*/g, '');
const pagePath = (value) => line(value, 80).replace(/[?#].*$/, '');

export async function reportRoutes(req, res, url) {
  if (req.method !== 'POST' || url.pathname !== '/api/report') return;
  if (!strictSameOrigin(req)) return json(res, 403, { error: 'Cross-site request blocked.' });
  const d = await body(req, 8000),
    isError = d.kind === 'error',
    message = line(d.message, isError ? 300 : 1500);
  if (message.length < (isError ? 1 : 5))
    return json(res, 400, { error: 'اكتب المشكلة في كلمتين على الأقل.', code: 'short' });
  if (!firebaseConfigured()) return json(res, 503, { error: 'البلاغات مش متاحة دلوقتي.' });
  // The shared limits keep a flood of reports from using up the free database quota.
  const allowed = isError
    ? withinRate(reportRate, 'errors:all', 120) && visitorAllowed(req, reportRate, 20)
    : withinRate(reportRate, 'issues:all', 60) && visitorAllowed(req, reportRate, 25);
  if (!allowed) return json(res, 429, { error: 'بلاغات كتير في وقت قصير. استنى شوية وجرّب تاني.' });
  const common = {
    page: pagePath(d.page),
    device: line(d.device, 60),
    at: FieldValue.serverTimestamp(),
    open: true,
  };
  if (isError) {
    // The same error from many visitors is one row with a count.
    const text = maskPrivate(message),
      where = maskPrivate(line(d.where, 160)),
      id = `e-${crypto.createHash('sha256').update(`${text}|${where}`).digest('hex').slice(0, 24)}`;
    await reportsRef()
      .doc(id)
      .set(
        { ...common, kind: 'error', message: text, where, count: FieldValue.increment(1) },
        { merge: true },
      );
  } else await reportsRef().add({ ...common, kind: 'issue', message, contact: line(d.contact, 120) });
  return json(res, 201, { ok: true });
}

export async function adminReportRoutes(req, res, url) {
  if (!url.pathname.startsWith('/api/admin/reports')) return;
  if (!firebaseConfigured()) return json(res, 503, { error: 'Firebase is not configured.' });
  if (req.method === 'GET' && url.pathname === '/api/admin/reports') {
    const snap = await reportsRef().orderBy('at', 'desc').limit(100).get();
    return json(res, 200, {
      reports: snap.docs.map((doc) => ({
        id: doc.id,
        ...doc.data(),
        at: doc.get('at')?.toDate().toISOString() || null,
      })),
    });
  }
  const id = url.pathname.match(/^\/api\/admin\/reports\/([\w-]{1,60})$/)?.[1];
  if (req.method === 'POST' && id) {
    if (!strictSameOrigin(req)) return json(res, 403, { error: 'Cross-site request blocked.' });
    const { open } = await body(req, 1000);
    if (typeof open !== 'boolean') return json(res, 400, { error: 'open must be true or false.' });
    const ref = reportsRef().doc(id);
    if (!(await ref.get()).exists) return json(res, 404, { error: 'البلاغ مش موجود.' });
    await ref.update({ open });
    await audit(req, open ? 'report.reopen' : 'report.close', { report: id });
    return json(res, 200, { ok: true });
  }
  return json(res, 404, { error: 'Not found' });
}
