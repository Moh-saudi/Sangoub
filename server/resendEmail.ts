const VALID_EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const BLOCKED_EMAIL_DOMAINS = ['.local', '.invalid', '.example'];
const RESEND_BATCH_SIZE = 100;

export function isResendConfigured(apiKey?: string): boolean {
  const resolved = (apiKey ?? process.env.RESEND_API_KEY ?? '').trim();
  return Boolean(resolved);
}

export function getResendFromAddress(from?: string): string {
  const resolved = (from ?? process.env.RESEND_FROM_EMAIL ?? '').trim();
  return resolved || 'سنجوب لتكنولوجيا التوصيل <notifications@sangoub.el7lm.com>';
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

export interface SangoubEmailHtmlParams {
  title: string;
  body: string;
  ctaLabel?: string;
  ctaUrl?: string;
  imageUrl?: string | null;
  audienceLabel?: string;
  typeLabel?: string;
  appOrigin?: string;
}

export function buildSangoubNotificationEmailHtml(params: SangoubEmailHtmlParams): string {
  const origin = (params.appOrigin || 'https://sangoub.el7lm.com').replace(/\/+$/, '');
  const logoUrl = `${origin}/brand/sangoub-mark-white-256.png`;
  const playStoreUrl = 'https://play.google.com/store/apps/details?id=com.el7lm.sangoub';
  const safeTitle = escapeHtml(params.title || 'إشعار جديد من سنجوب');
  const safeBody = escapeHtml(params.body || '').replace(/\r?\n/g, '<br />');
  const safeCtaLabel = escapeHtml(params.ctaLabel || 'فتح سنجوب');
  const safeCtaUrl = escapeHtml(safeHttpsOrRelativeUrl(params.ctaUrl) || origin);
  const safeImageUrl = safeHttpsOrRelativeUrl(params.imageUrl);
  const metaBadge = [params.typeLabel, params.audienceLabel].filter(Boolean).map(escapeHtml).join(' · ');

  return `<!doctype html>
<html lang="ar" dir="rtl">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>${safeTitle}</title>
</head>
<body style="margin:0;padding:0;background-color:#f1f5f9;font-family:Tahoma,Arial,sans-serif;color:#0f172a;direction:rtl;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color:#f1f5f9;padding:24px 12px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:600px;background-color:#ffffff;border-radius:20px;overflow:hidden;border:1px solid #e2e8f0;">
          <tr>
            <td style="background-color:#15323E;padding:20px 24px;border-bottom:4px solid #FF5900;">
              <table role="presentation" width="100%" cellspacing="0" cellpadding="0">
                <tr>
                  <td style="vertical-align:middle;">
                    <table role="presentation" cellspacing="0" cellpadding="0">
                      <tr>
                        <td style="padding-left:12px;vertical-align:middle;">
                          <img src="${escapeHtml(logoUrl)}" alt="سنجوب" width="44" height="44" style="display:block;width:44px;height:44px;border-radius:12px;background:#FF5900;object-fit:contain;" />
                        </td>
                        <td style="vertical-align:middle;">
                          <div style="font-size:17px;font-weight:800;color:#ffffff;line-height:1.3;">سنجوب لتكنولوجيا التوصيل</div>
                          <div style="font-size:12px;color:#cbd5e1;margin-top:2px;">العاصمة الإدارية الجديدة · خدمات التوصيل الذكي</div>
                        </td>
                      </tr>
                    </table>
                  </td>
                  ${metaBadge ? `<td align="left" style="vertical-align:middle;"><span style="display:inline-block;background:rgba(255,89,0,0.18);border:1px solid rgba(255,89,0,0.45);color:#fed7aa;font-size:11px;font-weight:700;padding:4px 10px;border-radius:999px;">${metaBadge}</span></td>` : ''}
                </tr>
              </table>
            </td>
          </tr>
          ${
            safeImageUrl
              ? `<tr><td style="padding:0;background-color:#0f172a;"><img src="${escapeHtml(safeImageUrl)}" alt="${safeTitle}" style="display:block;width:100%;max-height:260px;object-fit:cover;" /></td></tr>`
              : ''
          }
          <tr>
            <td style="padding:28px 24px;text-align:right;">
              <h1 style="margin:0 0 14px 0;font-size:20px;line-height:1.45;font-weight:800;color:#0f172a;">${safeTitle}</h1>
              <p style="margin:0 0 24px 0;font-size:15px;line-height:1.75;color:#334155;">${safeBody}</p>
              <table role="presentation" cellspacing="0" cellpadding="0">
                <tr>
                  <td style="border-radius:12px;background-color:#FF5900;">
                    <a href="${safeCtaUrl}" target="_blank" rel="noopener noreferrer" style="display:inline-block;padding:13px 26px;font-size:14px;font-weight:800;color:#ffffff;text-decoration:none;border-radius:12px;">${safeCtaLabel}</a>
                  </td>
                </tr>
              </table>
            </td>
          </tr>
          <tr>
            <td style="padding:18px 24px;background-color:#f8fafc;border-top:1px solid #e2e8f0;text-align:right;">
              <div style="font-size:12px;color:#475569;margin-bottom:6px;">
                تطبيق سنجوب على الأندرويد:
                <a href="${playStoreUrl}" target="_blank" rel="noopener noreferrer" style="color:#FF5900;font-weight:700;text-decoration:underline;">التحميل والتحديث من Google Play</a>
              </div>
              <div style="font-size:11px;color:#94a3b8;">© سنجوب لتكنولوجيا التوصيل · هذه الرسالة مرسلة من منصة سنجوب عبر ${escapeHtml(origin)}</div>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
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
  const headers = {
    Authorization: `Bearer ${resolvedApiKey}`,
    'Content-Type': 'application/json',
  };

  if (valid.length === 1) {
    try {
      const response = await fetcher('https://api.resend.com/emails', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          from,
          to: [valid[0]],
          subject: options.subject,
          html: options.html,
          text: options.text,
          ...(replyTo ? { reply_to: replyTo } : {}),
        }),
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
    const payload = batch.map((email) => ({
      from,
      to: [email],
      subject: options.subject,
      html: options.html,
      text: options.text,
      ...(replyTo ? { reply_to: replyTo } : {}),
    }));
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
