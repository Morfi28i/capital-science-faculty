import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { applicationDefault, cert, getApps, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { FieldValue, getFirestore } from 'firebase-admin/firestore';
import { clientIp, root } from './core.js';

// The generated config only changes at build time, so read it once instead of on every request.
let generatedWebConfig;
function firebaseWebConfig() {
  if (generatedWebConfig === undefined) {
    try {
      generatedWebConfig = JSON.parse(
        readFileSync(path.join(root, 'public', 'firebase-config.json'), 'utf8'),
      );
    } catch {
      generatedWebConfig = {};
    }
  }
  const generated = generatedWebConfig;
  let appHosting = {};
  try {
    appHosting = JSON.parse(process.env.FIREBASE_WEBAPP_CONFIG || '{}');
  } catch {}
  const project = { ...generated, ...appHosting };
  return {
    apiKey: project.apiKey || process.env.FIREBASE_API_KEY,
    authDomain: project.authDomain || process.env.FIREBASE_AUTH_DOMAIN,
    projectId: project.projectId || process.env.FIREBASE_PROJECT_ID,
    appId: project.appId || process.env.FIREBASE_APP_ID,
    messagingSenderId: project.messagingSenderId || process.env.FIREBASE_MESSAGING_SENDER_ID,
  };
}
const firebaseServiceAccountFile = () =>
  process.env.FIREBASE_SERVICE_ACCOUNT_FILE || '/etc/secrets/firebase-service-account.json';
const firebaseCredentialsAvailable = () =>
  Boolean(process.env.FIREBASE_SERVICE_ACCOUNT_JSON) ||
  existsSync(firebaseServiceAccountFile()) ||
  Boolean(process.env.FIREBASE_CONFIG) ||
  Boolean(process.env.K_SERVICE);
const firebaseConfigured = () =>
  Object.values(firebaseWebConfig()).every(Boolean) && firebaseCredentialsAvailable();
function firebase() {
  if (!firebaseConfigured()) throw new Error('Firebase is not fully configured.');
  let app = getApps()[0];
  if (!app) {
    let projectId = process.env.FIREBASE_PROJECT_ID || '';
    try {
      projectId = projectId || JSON.parse(process.env.FIREBASE_CONFIG || '{}').projectId || '';
    } catch {}
    if (process.env.FIREBASE_SERVICE_ACCOUNT_JSON || existsSync(firebaseServiceAccountFile())) {
      let serviceAccount;
      try {
        serviceAccount = process.env.FIREBASE_SERVICE_ACCOUNT_JSON
          ? JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT_JSON)
          : JSON.parse(readFileSync(firebaseServiceAccountFile(), 'utf8'));
      } catch {
        throw new Error('Firebase Admin service-account secret must contain valid JSON.');
      }
      app = initializeApp({
        credential: cert(serviceAccount),
        projectId: projectId || serviceAccount.project_id,
      });
    } else
      app = initializeApp({
        credential: applicationDefault(),
        ...(projectId ? { projectId } : {}),
      });
  }
  return { auth: getAuth(app), db: getFirestore(app) };
}
async function verifiedFirebaseUser(req) {
  const token = String(req.headers.authorization || '').replace(/^Bearer\s+/i, '');
  if (!token) throw Object.assign(new Error('Sign in to continue.'), { status: 401 });
  const { auth } = firebase();
  return auth.verifyIdToken(token, true);
}
// Record dashboard actions that change sync behaviour. Never blocks the action itself.
async function audit(req, action, detail = {}) {
  try {
    await firebase()
      .db.collection('audit')
      .add({
        action,
        ip: clientIp(req),
        at: FieldValue.serverTimestamp(),
        ...detail,
      });
  } catch (error) {
    console.error('Audit log write failed:', error.message);
  }
}

export { audit, firebase, firebaseConfigured, firebaseWebConfig, verifiedFirebaseUser };
