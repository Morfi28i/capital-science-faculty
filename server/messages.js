import { FieldValue } from 'firebase-admin/firestore';

const messageBursts = new Map();
function messageAllowed(uid) {
  const now = Date.now(),
    recent = (messageBursts.get(uid) || []).filter((at) => now - at < 10 * 60_000);
  if (recent.length >= 8) return false;
  recent.push(now);
  messageBursts.set(uid, recent);
  return true;
}
function threadUpdate(sender, text) {
  return {
    thread: {
      lastAt: FieldValue.serverTimestamp(),
      preview: String(text).replace(/\s+/g, ' ').slice(0, 140),
      lastSender: sender,
      ...(sender === 'user' ? { adminUnread: FieldValue.increment(1) } : {}),
    },
  };
}
function senderOf(message) {
  return message.sender === 'user' ? 'user' : 'admin';
}

export { messageAllowed, senderOf, threadUpdate };
