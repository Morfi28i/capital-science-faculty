import { mailConfigured, sendAuthEmail, sendProfileNotice } from '../mail.js';
import { NEW_SITE, escapeHtml } from './core.js';

const emailNotificationsEnabled = () => Boolean(process.env.RESEND_API_KEY) || mailConfigured();
const PROFILE_NOTICE_TO = 'essamsidek123@gmail.com';
// An uploaded profile photo (a data: URL) as an email attachment; ready-made portraits return null.
function photoFrom(picture) {
  const match = String(picture || '').match(/^data:image\/(png|jpeg|webp);base64,([A-Za-z0-9+/=]+)$/);
  if (!match) return null;
  const ext = match[1] === 'jpeg' ? 'jpg' : match[1];
  return { filename: `student-profile.${ext}`, content: match[2], type: `image/${match[1]}` };
}
async function sendRegistrationEmail(profile, isUpdate = false, photoAttachment = null, changedFields = []) {
  // The site's Gmail sends the branded notice; Resend stays as the older fallback.
  if (mailConfigured())
    return sendProfileNotice(PROFILE_NOTICE_TO, profile, {
      isUpdate,
      changed: changedFields,
      photo: photoAttachment,
    });
  const isDataPicture = String(profile.picture || '').startsWith('data:image/');
  const picture = isDataPicture
    ? ''
    : escapeHtml(
        String(profile.picture || '').startsWith('/avatars/')
          ? new URL(
              profile.picture,
              process.env.PUBLIC_URL || 'https://capital-science-faculty.onrender.com',
            ).toString()
          : profile.picture,
      );
  const pictureDescription = isDataPicture ? 'Attached to this email' : profile.picture || 'Not supplied';
  const response = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${process.env.RESEND_API_KEY}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      from: process.env.RESEND_FROM || 'onboarding@resend.dev',
      to: [PROFILE_NOTICE_TO],
      subject: isUpdate
        ? 'Capital Science Faculty profile updated'
        : 'New Capital Science Faculty registration',
      text: `${isUpdate ? 'Profile update' : 'New registration'}\nAccount ID: ${profile.id}\nFirst name: ${profile.firstName || ''}\nFather's name: ${profile.fatherName || ''}\nFamily name: ${profile.lastName || ''}\nFull name: ${profile.name}\nEmail: ${profile.email || 'Not supplied'}\nPhone: ${profile.phone || 'Not supplied'}\nGender: ${profile.gender}\nPicture: ${pictureDescription}${isUpdate ? `\nChanged values: ${changedFields.join(', ') || 'None'}` : ''}`,
      html: `<div style="font-family:Arial,sans-serif;max-width:560px;margin:auto;padding:24px;color:#24362c"><h2>${isUpdate ? 'Student profile updated' : 'New student registration'}</h2>${isUpdate ? `<p><b>Changed values:</b> ${escapeHtml(changedFields.join(', ') || 'None')}</p>` : ''}<p><b>Account ID:</b> ${escapeHtml(profile.id)}</p><p><b>First name:</b> ${escapeHtml(profile.firstName || '')}</p><p><b>Father’s name:</b> ${escapeHtml(profile.fatherName || '')}</p><p><b>Family name:</b> ${escapeHtml(profile.lastName || '')}</p><p><b>Full name:</b> ${escapeHtml(profile.name)}</p><p><b>Email:</b> ${escapeHtml(profile.email || 'Not supplied')}</p><p><b>Phone:</b> ${escapeHtml(profile.phone || 'Not supplied')}</p><p><b>Gender:</b> ${escapeHtml(profile.gender)}</p><p><b>Profile picture:</b> ${isDataPicture ? 'Attached to this email' : picture ? `<a href="${picture}">View portrait</a>` : 'Not supplied'}</p></div>`,
      ...(photoAttachment
        ? { attachments: [{ filename: photoAttachment.filename, content: photoAttachment.content }] }
        : {}),
    }),
    signal: AbortSignal.timeout(8000),
  });
  if (!response.ok) {
    const result = await response.json().catch(() => ({}));
    throw new Error(
      `Email provider returned HTTP ${response.status}${result.message ? `: ${result.message}` : ''}`,
    );
  }
  return response.json();
}
async function sendManagedEmail(to, subject, message) {
  // The site's Gmail sends a branded notice with the message; Resend stays as the older fallback.
  if (mailConfigured())
    return sendAuthEmail('message', to, `${NEW_SITE}/profile`, {
      subject: subject.slice(0, 180),
      message: message.slice(0, 10000),
    });
  const response = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${process.env.RESEND_API_KEY}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      from: process.env.RESEND_FROM || 'onboarding@resend.dev',
      to: [to],
      subject: subject.slice(0, 180),
      text: message.slice(0, 10000),
      html: `<div style="font-family:Arial,sans-serif;white-space:pre-wrap">${escapeHtml(message.slice(0, 10000))}</div>`,
    }),
    signal: AbortSignal.timeout(10000),
  });
  if (!response.ok) throw new Error(`Email provider returned HTTP ${response.status}`);
  return response.json();
}

export { PROFILE_NOTICE_TO, emailNotificationsEnabled, photoFrom, sendManagedEmail, sendRegistrationEmail };
