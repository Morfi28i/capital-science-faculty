import { L2 } from '/site/state.js';

// ---------- Password rules ----------
// A new password needs 8+ characters with both letters and numbers, and must not be a common password
// or the email's name part. Each rule is shown as a live checklist under the field.
const commonPasswords = new Set([
  '12345678',
  '123456789',
  '1234567890',
  'password',
  'password1',
  'password123',
  'qwerty123',
  'qwertyui',
  '11111111',
  '00000000',
  'abcd1234',
  'abc12345',
  'iloveyou',
  'admin123',
  'welcome1',
  'ahmed1234',
  'mohamed123',
  'egypt123',
  '12341234',
  'aa123456',
  'a1234567',
  'p@ssw0rd',
  'passw0rd',
  '1q2w3e4r',
]);
const passwordRules = [
  ['len', (v) => v.length >= 8, ['٨ حروف أو أكتر', '8 or more characters']],
  ['letter', (v) => /\p{L}/u.test(v), ['فيها حروف', 'Contains a letter']],
  ['digit', (v) => /\d/.test(v), ['فيها أرقام', 'Contains a number']],
  [
    'common',
    (v, email = '') =>
      Boolean(v) &&
      !commonPasswords.has(v.toLowerCase()) &&
      new Set(v.toLowerCase()).size >= 4 &&
      !(
        email &&
        v.toLowerCase().includes(email.split('@')[0].toLowerCase()) &&
        email.split('@')[0].length > 2
      ),
    ['مش سهلة التخمين', 'Not easy to guess'],
  ],
];
function passwordProblem(value, email = '') {
  const failed = passwordRules.find(([, ok]) => !ok(value, email));
  if (!failed) return '';
  return {
    len: L2('كلمة المرور لازم تكون ٨ حروف أو أكتر.', 'Use at least 8 characters.'),
    letter: L2('كلمة المرور لازم يكون فيها حروف.', 'Include at least one letter.'),
    digit: L2('كلمة المرور لازم يكون فيها أرقام.', 'Include at least one number.'),
    common: L2(
      'كلمة المرور دي سهلة التخمين. اختار واحدة تانية.',
      'That password is too easy to guess. Choose another.',
    ),
  }[failed[0]];
}

export { passwordProblem, passwordRules };
