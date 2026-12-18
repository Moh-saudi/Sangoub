# قوالب رسائل البريد في Supabase

هذه رسائل الحسابات (تفعيل الحساب، تغيير كلمة المرور، وغيرها). تُرسل عبر Resend من خلال SMTP في Supabase.

## مكان كل قالب

في Supabase افتح: Authentication ← Emails ← Templates. لكل نوع، انسخ الموضوع (Subject) من `subjects.json` ومحتوى الملف كاملاً إلى Message body.

| النوع في Supabase | الملف |
|---|---|
| Confirm sign up | `confirm-signup.html` |
| Invite user | `invite-user.html` |
| Magic link | `magic-link.html` |
| Change email address | `change-email.html` |
| Reset password | `reset-password.html` |
| Reauthentication | `reauthentication.html` |

## ملاحظات

- في أعلى كل رسالة شخصية سنجوب بوضعية تناسبها (ترحيب، هاتف، جري، دبوس العنوان، احتفال، غمزة)، من `public/brand/email/` (حوالي 27KB لكل صورة). إذا حجب برنامج البريد الصور تبقى الرسالة مفهومة والزر يعمل.

- المتغيرات `{{ .TokenHash }}` و`{{ .RedirectTo }}` و`{{ .Email }}` و`{{ .NewEmail }}` و`{{ .Token }}` يستبدلها Supabase. لا تغيّرها.
- زر كل رسالة يفتح `https://sangoub.el7lm.com/auth/confirm` على نطاقنا، وليس رابط supabase.co. هذا المسار في `server/authConfirmRedirect.ts` يحوّل الضغطة إلى Supabase بنفس الرمز والنوع والوجهة، فيتحقق Supabase منها كما كان. الهدف أن تطابق روابط الرسالة نطاق الإرسال، حتى لا تعتبرها برامج البريد رسالة مزعجة.
- الصق القوالب في Supabase **بعد** نجاح بناء Cloudflare الذي يحتوي هذا المسار، وإلا فلن تعمل الأزرار.
- عناوين إعادة التوجيه المسموحة في Authentication ← URL Configuration يجب أن تحتوي على:
  - `https://sangoub.el7lm.com`
  - `https://sangoub.el7lm.com/**`
  - `com.el7lm.sangoub://auth/callback`
- إعدادات SMTP: المضيف `smtp.resend.com`، والمنفذ `465`، واسم المستخدم `resend`، والمرسل `team@sangoub.el7lm.com` باسم `سنجوب لتكنولوجيا التوصيل`.
