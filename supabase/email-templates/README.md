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

- صورة شخصية سنجوب في أعلى كل رسالة تُحمَّل من `https://sangoub.el7lm.com/brand/email/sangoub-mascot.png` (الملف `public/brand/email/sangoub-mascot.png`، حجمه 20KB). إذا حجب برنامج البريد الصور تبقى الرسالة مفهومة والزر يعمل.

- المتغيرات `{{ .ConfirmationURL }}` و`{{ .Email }}` و`{{ .NewEmail }}` و`{{ .Token }}` يستبدلها Supabase. لا تغيّرها.
- عناوين إعادة التوجيه المسموحة في Authentication ← URL Configuration يجب أن تحتوي على:
  - `https://sangoub.el7lm.com`
  - `https://sangoub.el7lm.com/**`
  - `com.el7lm.sangoub://auth/callback`
- إعدادات SMTP: المضيف `smtp.resend.com`، والمنفذ `465`، واسم المستخدم `resend`، والمرسل `noreply@sangoub.el7lm.com` باسم `سنجوب`.
