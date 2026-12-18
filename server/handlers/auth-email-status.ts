import { requireSameOriginJson } from '../publicRequest.ts';
import { AdminError, adminError } from '../adminRequest.ts';
import { supabaseAdminClient } from '../supabaseAdmin.ts';

/**
 * Tells the forgot-password form whether an email has an account.
 * Answering that reveals who is registered, so every caller is held to a
 * small number of checks: a Cloudflare rate limit binding when the worker
 * has one, and a per-isolate window that always applies.
 */
export const EMAIL_STATUS_WINDOW_MS = 10 * 60 * 1000;
export const EMAIL_STATUS_MAX_CHECKS = 5;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

type RateLimiter = { limit(options: { key: string }): Promise<{ success: boolean }> };

const recentChecks = new Map<string, number[]>();

export function allowEmailStatusCheck(key: string, now = Date.now()): boolean {
  const since = now - EMAIL_STATUS_WINDOW_MS;
  const kept = (recentChecks.get(key) || []).filter((time) => time > since);
  if (kept.length >= EMAIL_STATUS_MAX_CHECKS) {
    recentChecks.set(key, kept);
    return false;
  }
  kept.push(now);
  recentChecks.set(key, kept);
  if (recentChecks.size > 5000) {
    for (const [entry, times] of recentChecks) {
      if (!times.some((time) => time > since)) recentChecks.delete(entry);
    }
  }
  return true;
}

export function resetEmailStatusChecks() {
  recentChecks.clear();
}

function callerKey(req: any): string {
  const headers = req.headers || {};
  const forwarded = String(headers['x-forwarded-for'] || '').split(',')[0].trim();
  return String(headers['cf-connecting-ip'] || forwarded || 'unknown');
}

function escapeLike(value: string) {
  return value.replace(/[\\%_]/g, (char) => '\\' + char);
}

const TOO_MANY = 'حاولت عدة مرات. انتظر 10 دقائق ثم حاول مرة أخرى.';

export default async function handler(req: any, res: any) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });
  try {
    requireSameOriginJson(req);
    const input = req.body;
    const email = typeof input?.email === 'string' ? input.email.trim().toLowerCase() : '';
    if (!email || email.length > 254 || !EMAIL_PATTERN.test(email)) {
      throw new AdminError(400, 'اكتب البريد الإلكتروني بشكل صحيح.');
    }
    const key = callerKey(req);
    const limiter = req.env?.AUTH_EMAIL_LIMITER as RateLimiter | undefined;
    if (limiter && typeof limiter.limit === 'function') {
      const { success } = await limiter.limit({ key });
      if (!success) throw new AdminError(429, TOO_MANY);
    }
    if (!allowEmailStatusCheck(key)) throw new AdminError(429, TOO_MANY);

    const { data, error } = await supabaseAdminClient()
      .from('profiles')
      .select('id')
      .ilike('email', escapeLike(email))
      .limit(1);
    if (error) throw new AdminError(503, 'تعذر التحقق من البريد الآن. حاول بعد قليل.');
    return res.status(200).json({ registered: Array.isArray(data) && data.length > 0 });
  } catch (error) {
    return adminError(res, error);
  }
}
