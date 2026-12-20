const VALID_EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const BLOCKED_EMAIL_DOMAINS = ['.local', '.invalid', '.example'];
const RESEND_BATCH_SIZE = 100;

export function isResendConfigured(apiKey?: string): boolean {
  const resolved = (apiKey ?? process.env.RESEND_API_KEY ?? '').trim();
  return Boolean(resolved);
}

export function getResendFromAddress(from?: string): string {
  const resolved = (from ?? process.env.RESEND_FROM_EMAIL ?? '').trim();
  return resolved || 'سنجوب لتكنولوجيا التوصيل <team@sangoub.el7lm.com>';
}

export function normalizeValidEmail(value?: string | null): string | null {
  if (typeof value !== 'string') return null;
  const email = value.trim().toLowerCase();
  if (!email || email.length > 254 || !VALID_EMAIL_RE.test(email)) return null;
  const domain = email.slice(email.lastIndexOf('@') + 1);
  if (BLOCKED_EMAIL_DOMAINS.some((suffix) => domain.endsWith(suffix))) return null;
  return email;
}

export function escapeHtml(value: string): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function safeHttpsOrRelativeUrl(url?: string | null): string | null {
  if (typeof url !== 'string' || !url.trim()) return null;
  const trimmed = url.trim();
  if (trimmed.startsWith('/')) return trimmed;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' ? parsed.href : null;
  } catch {
    return null;
  }
}

export type SangoubEmailKind = 'promo' | 'operational' | 'alert' | 'general' | 'welcome';

export interface SangoubEmailHtmlParams {
  title: string;
  body: string;
  ctaLabel?: string;
  ctaUrl?: string;
  imageUrl?: string | null;
  audienceLabel?: string;
  typeLabel?: string;
  appOrigin?: string;
  /** Picks the Sangoub pose at the top of the email. */
  kind?: SangoubEmailKind;
}

/** One pose of the Sangoub mascot per kind of message (public/brand/email). */
const MASCOT_BY_KIND: Record<SangoubEmailKind, string> = {
  promo: 'celebrate',
  operational: 'quick',
  alert: 'reset',
  general: 'welcome',
  welcome: 'welcome',
};

export const SANGOUB_SIGNATURE = {
  name: 'فريق سنجوب لتكنولوجيا التوصيل',
  role: 'للتواصل والدعم: 01029613338 / 01094974002 · sangoub@el7lm.com',
};

const EMAIL_FONT = "'Cairo','Segoe UI',Tahoma,Arial,sans-serif";
const PLAY_STORE_URL = 'https://play.google.com/store/apps/details?id=com.el7lm.sangoub';

export interface SangoubEmailFrame {
  origin?: string;
  title: string;
  preheader?: string;
  /** Mascot pose file name under /brand/email, e.g. 'welcome'. */
  mascot?: string;
  imageUrl?: string | null;
  label?: string;
  /** Trusted HTML placed under the title. Escape any user text before passing it. */
  bodyHtml: string;
  ctaLabel?: string;
  ctaUrl?: string;
  /** Adds a footer link that stops campaign emails to this address. */
  unsubscribeUrl?: string;
}

/** The one Sangoub email frame: mascot or banner, title, body, button, signature, footer. */
export function renderSangoubEmail(frame: SangoubEmailFrame): string {
  const origin = (frame.origin || 'https://sangoub.el7lm.com').replace(/\/+$/, '');
  const font = EMAIL_FONT;
  const safeTitle = escapeHtml(frame.title);
  const safeImageUrl = safeHttpsOrRelativeUrl(frame.imageUrl);
  const mascotUrl = `${origin}/brand/email/sangoub-${frame.mascot || 'welcome'}.png`;
  const ctaUrl = frame.ctaLabel ? safeHttpsOrRelativeUrl(frame.ctaUrl) || origin : null;
  const unsubscribeUrl = safeHttpsOrRelativeUrl(frame.unsubscribeUrl);

  return `<!doctype html>
<html lang="ar" dir="rtl">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="light">
<meta name="supported-color-schemes" content="light">
<title>${safeTitle}</title>
</head>
<body style="margin:0;padding:0;background-color:#F3F4F6;direction:rtl;">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;">${escapeHtml(frame.preheader || '')}</div>
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color:#F3F4F6;">
<tr><td align="center" style="padding:28px 12px;">
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:560px;background-color:#ffffff;border-radius:28px;border:1px solid #E5E7EB;">
${
  safeImageUrl
    ? `<tr><td style="padding:0;"><img src="${escapeHtml(safeImageUrl)}" alt="${safeTitle}" width="560" style="display:block;width:100%;max-width:560px;height:auto;border:0;border-radius:28px 28px 0 0;"></td></tr>`
    : `<tr><td align="center" style="padding:28px 28px 0 28px;"><img src="${escapeHtml(mascotUrl)}" width="140" height="140" alt="سنجوب" style="display:block;width:140px;height:140px;border:0;"></td></tr>`
}
<tr><td style="padding:22px 32px 0 32px;text-align:right;">
${frame.label ? `<p style="margin:0 0 8px 0;font-family:${font};font-size:13px;font-weight:bold;color:#FF5900;">${escapeHtml(frame.label)}</p>` : ''}
<h1 style="margin:0;font-family:${font};font-size:22px;line-height:1.5;font-weight:bold;color:#111827;">${safeTitle}</h1>
${frame.bodyHtml}
</td></tr>
${
  ctaUrl
    ? `<tr><td style="padding:24px 32px 0 32px;text-align:right;">
<table role="presentation" cellspacing="0" cellpadding="0"><tr>
<td style="border-radius:999px;background-color:#FF5900;">
<a href="${escapeHtml(ctaUrl)}" target="_blank" rel="noopener noreferrer" style="display:inline-block;padding:14px 30px;font-family:${font};font-size:15px;font-weight:bold;color:#ffffff;text-decoration:none;border-radius:999px;">${escapeHtml(frame.ctaLabel || '')}</a>
</td></tr></table>
</td></tr>`
    : ''
}
<tr><td style="padding:28px 32px 0 32px;text-align:right;">
<p style="margin:0;font-family:${font};font-size:14px;line-height:1.8;color:#374151;">مع خالص التحية،</p>
<p style="margin:2px 0 0 0;font-family:${font};font-size:15px;line-height:1.6;font-weight:bold;color:#111827;">${escapeHtml(SANGOUB_SIGNATURE.name)}</p>
<p style="margin:0;font-family:${font};font-size:13px;line-height:1.6;color:#6B7280;">${escapeHtml(SANGOUB_SIGNATURE.role)}</p>
</td></tr>
<tr><td style="padding:24px 32px 0 32px;"><div style="height:1px;background-color:#F3F4F6;line-height:1px;font-size:1px;">&nbsp;</div></td></tr>
<tr><td align="center" style="padding:16px 28px 26px 28px;">
<p style="margin:0 0 6px 0;font-family:${font};font-size:12px;line-height:1.7;color:#6B7280;">اطلب أسرع من تطبيق سنجوب: <a href="${PLAY_STORE_URL}" target="_blank" rel="noopener noreferrer" style="color:#FF5900;font-weight:bold;">Google Play</a></p>
<p style="margin:0 0 6px 0;font-family:${font};font-size:12px;line-height:1.7;color:#6B7280;" dir="ltr"><a href="mailto:sangoub@el7lm.com" style="color:#6B7280;text-decoration:none;">sangoub@el7lm.com</a> · <a href="tel:+201029613338" style="color:#6B7280;text-decoration:none;">01029613338</a> · <a href="tel:+201094974002" style="color:#6B7280;text-decoration:none;">01094974002</a></p>
<p style="margin:0;font-family:${font};font-size:12px;line-height:1.7;color:#9CA3AF;"><span style="color:#FF5900;font-weight:bold;">سنجوب لتكنولوجيا التوصيل</span> · <a href="${escapeHtml(origin)}" style="color:#9CA3AF;">sangoub.el7lm.com</a></p>
${
  unsubscribeUrl
    ? `<p style="margin:10px 0 0 0;font-family:${font};font-size:11px;line-height:1.7;color:#9CA3AF;">وصلتك هذه الرسالة لأن لديك حساباً في سنجوب. <a href="${escapeHtml(unsubscribeUrl)}" target="_blank" rel="noopener noreferrer" style="color:#6B7280;">إلغاء الاشتراك في رسائل العروض</a></p>`
    : ''
}
</td></tr>
</table>
</td></tr>
</table>
</body>
</html>`;
}

/** A paragraph of user text: escaped, with line breaks kept. */
export function emailParagraph(text: string): string {
  return `<p style="margin:12px 0 0 0;font-family:${EMAIL_FONT};font-size:15px;line-height:1.9;color:#374151;">${escapeHtml(text).replace(/\r?\n/g, '<br />')}</p>`;
}

export function buildSangoubNotificationEmailHtml(params: SangoubEmailHtmlParams & { unsubscribeUrl?: string }): string {
  return renderSangoubEmail({
    origin: params.appOrigin,
    title: params.title || 'رسالة جديدة من سنجوب',
    preheader: (params.body || '').replace(/\s+/g, ' ').slice(0, 110),
    mascot: MASCOT_BY_KIND[params.kind || 'general'] || 'welcome',
    imageUrl: params.imageUrl,
    label: params.typeLabel,
    bodyHtml: emailParagraph(params.body || ''),
    ctaLabel: params.ctaLabel || 'افتح سنجوب',
    ctaUrl: params.ctaUrl,
    unsubscribeUrl: params.unsubscribeUrl,
  });
}

/** Plain text twin of the HTML email, with the same signature. */
export function buildSangoubEmailText(title: string, body: string, ctaLabel: string, ctaUrl: string): string {
  return `${title}\n\n${body}\n\n${ctaLabel}: ${ctaUrl}\n\nمع خالص التحية،\n${SANGOUB_SIGNATURE.name}\n${SANGOUB_SIGNATURE.role}`;
}

export interface SendResendEmailsOptions {
  recipients: string[];
  subject: string;
  html: string;
  text: string;
  from?: string;
  replyTo?: string;
  apiKey?: string;
  fetchImpl?: typeof fetch;
  /** Per-recipient HTML, text or headers, such as a personal unsubscribe link. */
  personalize?: (email: string) => { html?: string; text?: string; headers?: Record<string, string> };
}

export interface SendResendEmailsResult {
  configured: boolean;
  attempted: number;
  sent: number;
  failed: number;
  error: string | null;
  ids: string[];
}

export async function sendResendEmails(
  options: SendResendEmailsOptions
): Promise<SendResendEmailsResult> {
  const seen = new Set<string>();
  const valid: string[] = [];
  for (const raw of options.recipients || []) {
    const email = normalizeValidEmail(raw);
    if (email && !seen.has(email)) {
      seen.add(email);
      valid.push(email);
    }
  }

  const resolvedApiKey = (options.apiKey ?? process.env.RESEND_API_KEY ?? '').trim();
  if (!resolvedApiKey) {
    return {
      configured: false,
      attempted: valid.length,
      sent: 0,
      failed: 0,
      error: 'مفتاح Resend (RESEND_API_KEY) غير مضاف بعد في إعدادات Cloudflare Workers.',
      ids: [],
    };
  }

  if (valid.length === 0) {
    return {
      configured: true,
      attempted: 0,
      sent: 0,
      failed: 0,
      error: null,
      ids: [],
    };
  }

  const from = getResendFromAddress(options.from);
  const replyTo = normalizeValidEmail(options.replyTo);
  const fetcher = options.fetchImpl ?? fetch;
  const message = (email: string) => {
    const custom = options.personalize?.(email) || {};
    return {
      from,
      to: [email],
      subject: options.subject,
      html: custom.html ?? options.html,
      text: custom.text ?? options.text,
      ...(custom.headers ? { headers: custom.headers } : {}),
      ...(replyTo ? { reply_to: replyTo } : {}),
    };
  };
  const headers = {
    Authorization: `Bearer ${resolvedApiKey}`,
    'Content-Type': 'application/json',
  };

  if (valid.length === 1) {
    try {
      const response = await fetcher('https://api.resend.com/emails', {
        method: 'POST',
        headers,
        body: JSON.stringify(message(valid[0])),
      });
      const data: any = await response.json().catch(() => ({}));
      if (!response.ok) {
        return {
          configured: true,
          attempted: 1,
          sent: 0,
          failed: 1,
          error: String(data?.message || data?.error || `HTTP ${response.status}`),
          ids: [],
        };
      }
      return {
        configured: true,
        attempted: 1,
        sent: 1,
        failed: 0,
        error: null,
        ids: typeof data?.id === 'string' ? [data.id] : [],
      };
    } catch (err: any) {
      return {
        configured: true,
        attempted: 1,
        sent: 0,
        failed: 1,
        error: String(err?.message || 'تعذر الاتصال بخدمة Resend.'),
        ids: [],
      };
    }
  }

  let sent = 0;
  let failed = 0;
  let lastError: string | null = null;
  const ids: string[] = [];

  for (let i = 0; i < valid.length; i += RESEND_BATCH_SIZE) {
    const batch = valid.slice(i, i + RESEND_BATCH_SIZE);
    const payload = batch.map(message);
    try {
      const response = await fetcher('https://api.resend.com/emails/batch', {
        method: 'POST',
        headers,
        body: JSON.stringify(payload),
      });
      const data: any = await response.json().catch(() => ({}));
      if (!response.ok) {
        failed += batch.length;
        lastError = String(data?.message || data?.error || `HTTP ${response.status}`);
        continue;
      }
      sent += batch.length;
      if (Array.isArray(data?.data)) {
        for (const item of data.data) {
          if (typeof item?.id === 'string') ids.push(item.id);
        }
      }
    } catch (err: any) {
      failed += batch.length;
      lastError = String(err?.message || 'تعذر الاتصال بخدمة Resend.');
    }
  }

  return {
    configured: true,
    attempted: valid.length,
    sent,
    failed,
    error: lastError,
    ids,
  };
}
