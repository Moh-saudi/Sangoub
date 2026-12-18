import { writeFileSync } from 'node:fs';
const out = new URL('../supabase/email-templates', import.meta.url).pathname;
const SITE = 'https://sangoub.el7lm.com';

const MASCOT_BASE = 'https://sangoub.el7lm.com/brand/email/';
const FONT = "'Cairo','Segoe UI',Tahoma,Arial,sans-serif";

function page({ title, intro, button, after, note, code, mascot }) {
  const action = code
    ? `<tr><td align="center" style="padding:4px 28px 8px 28px;">
<div style="display:inline-block;padding:14px 26px;border-radius:16px;background-color:#FFF4ED;border:1px solid #FFD3B8;font-size:30px;font-weight:bold;letter-spacing:8px;color:#15323E;direction:ltr;font-family:${FONT};">${code}</div>
</td></tr>`
    : `<tr><td align="center" style="padding:4px 28px 8px 28px;">
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:360px;"><tr>
<td align="center" style="border-radius:999px;background-color:#FF5900;">
<a href="{{ .ConfirmationURL }}" target="_blank" style="display:block;padding:15px 24px;font-family:${FONT};font-size:16px;font-weight:bold;color:#ffffff;text-decoration:none;border-radius:999px;">${button}</a>
</td></tr></table>
</td></tr>`;
  const fallback = code
    ? ''
    : `<tr><td style="padding:18px 28px 0 28px;text-align:center;">
<p style="margin:0 0 6px 0;font-family:${FONT};font-size:12px;line-height:1.7;color:#6B7280;">الزر لا يعمل؟ انسخ الرابط وافتحه في المتصفح:</p>
<p style="margin:0;font-family:Arial,sans-serif;font-size:11px;line-height:1.6;word-break:break-all;direction:ltr;text-align:center;"><a href="{{ .ConfirmationURL }}" style="color:#9CA3AF;">{{ .ConfirmationURL }}</a></p>
</td></tr>`;
  return `<!doctype html>
<html lang="ar" dir="rtl">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="light">
<meta name="supported-color-schemes" content="light">
<title>${title}</title>
</head>
<body style="margin:0;padding:0;background-color:#F3F4F6;direction:rtl;">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;">${intro.replace(/<[^>]+>/g, '')}</div>
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color:#F3F4F6;">
<tr><td align="center" style="padding:28px 12px;">
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:520px;background-color:#ffffff;border-radius:28px;border:1px solid #E5E7EB;">
<tr><td align="center" style="padding:28px 28px 0 28px;">
<img src="${MASCOT_BASE}sangoub-${mascot}.png" width="150" height="150" alt="سنجوب" style="display:block;width:150px;height:150px;border:0;">
</td></tr>
<tr><td align="center" style="padding:14px 28px 0 28px;">
<h1 style="margin:0;font-family:${FONT};font-size:22px;line-height:1.5;font-weight:bold;color:#111827;">${title}</h1>
<p style="margin:10px 0 22px 0;font-family:${FONT};font-size:15px;line-height:1.9;color:#4B5563;">${intro}</p>
</td></tr>
${action}
<tr><td align="center" style="padding:10px 28px 0 28px;">
<p style="margin:0;font-family:${FONT};font-size:13px;line-height:1.8;color:#6B7280;">${after}</p>
</td></tr>
${fallback}
<tr><td style="padding:24px 28px 0 28px;"><div style="height:1px;background-color:#F3F4F6;line-height:1px;font-size:1px;">&nbsp;</div></td></tr>
<tr><td align="center" style="padding:16px 28px 26px 28px;">
<p style="margin:0 0 6px 0;font-family:${FONT};font-size:12px;line-height:1.7;color:#9CA3AF;">${note}</p>
<p style="margin:0;font-family:${FONT};font-size:12px;line-height:1.7;color:#9CA3AF;"><span style="color:#FF5900;font-weight:bold;">سنجوب</span> · توصيل سريع لكل طلباتك · <a href="${SITE}" style="color:#9CA3AF;">sangoub.el7lm.com</a></p>
</td></tr>
</table>
</td></tr>
</table>
</body>
</html>
`;
}

const ignore = 'إذا لم تطلب هذا، تجاهل الرسالة ولن يتغير شيء في حسابك.';
const templates = [
  { file: 'confirm-signup.html', mascot: 'welcome', subject: 'فعّل حسابك في سنجوب',
    title: 'أهلاً بك في سنجوب!', intro: 'اضغط الزر لتأكيد بريدك الإلكتروني وتفعيل حسابك، ثم ابدأ طلبك.',
    button: 'تأكيد البريد الإلكتروني', after: 'الرابط صالح لفترة محدودة. إذا انتهت صلاحيته، اطلب رابطاً جديداً من التطبيق.', note: 'إذا لم تنشئ حساباً في سنجوب، تجاهل هذه الرسالة.' },
  { file: 'reset-password.html', mascot: 'reset', subject: 'تغيير كلمة المرور في سنجوب',
    title: 'تغيير كلمة المرور', intro: 'وصلنا طلب لتغيير كلمة المرور لحسابك <span dir="ltr" style="unicode-bidi:embed;">{{ .Email }}</span>. اضغط الزر واختر كلمة مرور جديدة.',
    button: 'اختيار كلمة مرور جديدة', after: 'الرابط يعمل مرة واحدة ولفترة محدودة.', note: ignore },
  { file: 'magic-link.html', mascot: 'quick', subject: 'رابط الدخول إلى سنجوب',
    title: 'رابط الدخول إلى حسابك', intro: 'اضغط الزر لتسجيل الدخول إلى سنجوب دون كلمة مرور.',
    button: 'تسجيل الدخول', after: 'الرابط يعمل مرة واحدة ولفترة محدودة.', note: ignore },
  { file: 'change-email.html', mascot: 'new-address', subject: 'تأكيد تغيير البريد في سنجوب',
    title: 'تأكيد البريد الجديد', intro: 'طلبت تغيير بريد حسابك من <span dir="ltr" style="unicode-bidi:embed;">{{ .Email }}</span> إلى <span dir="ltr" style="unicode-bidi:embed;">{{ .NewEmail }}</span>. اضغط الزر لتأكيد التغيير.',
    button: 'تأكيد البريد الجديد', after: 'لن يتغير البريد قبل الضغط على الزر.', note: 'إذا لم تطلب هذا التغيير، تجاهل الرسالة وغيّر كلمة مرورك.' },
  { file: 'invite-user.html', mascot: 'celebrate', subject: 'دعوة للانضمام إلى سنجوب',
    title: 'لديك دعوة إلى سنجوب', intro: 'تمت دعوتك لإنشاء حساب في سنجوب. اضغط الزر لقبول الدعوة واختيار كلمة المرور.',
    button: 'قبول الدعوة', after: 'الرابط صالح لفترة محدودة. إذا انتهت صلاحيته، اطلب رابطاً جديداً من التطبيق.', note: 'إذا لم تكن تتوقع هذه الدعوة، تجاهل الرسالة.' },
];
for (const t of templates) writeFileSync(`${out}/${t.file}`, page(t));

writeFileSync(`${out}/reauthentication.html`, page({
  title: 'رمز التحقق', intro: 'استخدم هذا الرمز لتأكيد العملية في سنجوب.',
  code: '{{ .Token }}', mascot: 'secret', after: 'لا تشارك هذا الرمز مع أي شخص، حتى لو قال إنه من سنجوب.', note: ignore,
}));

const subjects = [...templates.map(t => [t.file, t.subject]), ['reauthentication.html', 'رمز التحقق من سنجوب']];
writeFileSync(`${out}/subjects.json`, JSON.stringify(Object.fromEntries(subjects), null, 2) + '\n');
console.log('ok');
