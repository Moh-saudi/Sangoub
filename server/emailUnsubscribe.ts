import { Buffer } from 'node:buffer';
import { createHmac, timingSafeEqual } from 'node:crypto';
import { escapeHtml, normalizeValidEmail } from './resendEmail.ts';

/**
 * Campaign emails carry a signed link: /api/email/unsubscribe?e=<email>&t=<signature>.
 * The signature proves the link came from us, so nobody can unsubscribe someone
 * else by guessing. Opening the link shows one button; pressing it, or a mail
 * client's one-click unsubscribe (RFC 8058), records the address in
 * public.email_unsubscribes, and later campaigns leave it out.
 */
export function unsubscribeSecret(): string | null {
  const explicit = (process.env.EMAIL_UNSUBSCRIBE_SECRET || '').trim();
  if (explicit) return explicit;
  const serverKey = (process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
  return serverKey ? 'sangoub-unsubscribe:' + serverKey : null;
}

export function unsubscribeToken(email: string, secret: string): string {
  return createHmac('sha256', secret).update(email.trim().toLowerCase()).digest('hex').slice(0, 40);
}

export function unsubscribeUrl(origin: string, email: string, secret: string | null): string | null {
  const normalized = normalizeValidEmail(email);
  if (!secret || !normalized) return null;
  const base = origin.replace(/\/+$/, '');
  return `${base}/api/email/unsubscribe?e=${encodeURIComponent(normalized)}&t=${unsubscribeToken(normalized, secret)}`;
}

/** Headers that give Gmail and others their own unsubscribe button. */
export function unsubscribeHeaders(url: string | null): Record<string, string> | undefined {
  if (!url) return undefined;
  return { 'List-Unsubscribe': `<${url}>`, 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' };
}

export function verifyUnsubscribe(email: string | null, token: string | null, secret: string | null): string | null {
  const normalized = normalizeValidEmail(email);
  if (!normalized || !token || !secret) return null;
  const expected = Buffer.from(unsubscribeToken(normalized, secret));
  const given = Buffer.from(token);
  return expected.length === given.length && timingSafeEqual(expected, given) ? normalized : null;
}

function page(title: string, message: string, form = ''): Response {
  const html = `<!doctype html>
<html lang="ar" dir="rtl">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>${escapeHtml(title)}</title></head>
<body style="margin:0;background:#F3F4F6;font-family:'Cairo','Segoe UI',Tahoma,Arial,sans-serif;color:#111827;">
<main style="max-width:440px;margin:48px auto;padding:32px 28px;background:#fff;border:1px solid #E5E7EB;border-radius:28px;text-align:center;">
<img src="/brand/email/sangoub-welcome.png" width="120" height="120" alt="سنجوب" style="display:block;margin:0 auto 12px;">
<h1 style="margin:0 0 10px;font-size:22px;">${escapeHtml(title)}</h1>
<p style="margin:0;font-size:15px;line-height:1.9;color:#4B5563;">${message}</p>
${form}
<p style="margin:24px 0 0;font-size:13px;"><a href="/" style="color:#FF5900;font-weight:bold;">العودة إلى سنجوب</a></p>
</main>
</body>
</html>`;
  return new Response(html, {
    status: 200,
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Robots-Tag': 'noindex, nofollow',
      'Referrer-Policy': 'no-referrer',
    },
  });
}

export async function handleUnsubscribe(
  request: Request,
  deps: { secret: string | null; record: (email: string) => Promise<void> },
): Promise<Response> {
  const url = new URL(request.url);
  const email = verifyUnsubscribe(url.searchParams.get('e'), url.searchParams.get('t'), deps.secret);
  if (!email) {
    return page('الرابط غير صالح', 'افتح رابط إلغاء الاشتراك من آخر رسالة وصلتك من سنجوب.');
  }
  const shown = `<bdi dir="ltr">${escapeHtml(email)}</bdi>`;
  if (request.method === 'POST') {
    try {
      await deps.record(email);
    } catch {
      return page('تعذر الحفظ', 'لم نستطع حفظ طلبك الآن. حاول مرة أخرى بعد قليل.');
    }
    return page('تم إلغاء الاشتراك', `لن تصل رسائل العروض إلى ${shown} بعد الآن. ستبقى رسائل حسابك وطلباتك والفواتير كما هي.`);
  }
  const action = escapeHtml(url.pathname + url.search);
  return page(
    'إلغاء الاشتراك في رسائل العروض',
    `سنوقف رسائل العروض والأخبار عن ${shown}. ستبقى رسائل حسابك وطلباتك والفواتير كما هي.`,
    `<form method="post" action="${action}" style="margin:22px 0 0;"><button type="submit" style="min-height:48px;padding:0 28px;border:0;border-radius:999px;background:#FF5900;color:#fff;font:inherit;font-size:15px;font-weight:bold;cursor:pointer;">إلغاء الاشتراك</button></form>`,
  );
}

/** Leaves out every address that used an unsubscribe link. */
export async function withoutUnsubscribed(
  emails: string[],
  lookup: (chunk: string[]) => Promise<string[]>,
): Promise<string[]> {
  const blocked = new Set<string>();
  for (let i = 0; i < emails.length; i += 200) {
    for (const email of await lookup(emails.slice(i, i + 200))) blocked.add(email.toLowerCase());
  }
  return emails.filter((email) => !blocked.has(email.toLowerCase()));
}
