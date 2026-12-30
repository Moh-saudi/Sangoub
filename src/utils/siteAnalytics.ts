import { Capacitor } from '@capacitor/core';
import type { VisitorEvent, VisitorSource } from '../types/siteAnalytics';
import { supabase } from '../lib/supabase';

export const PLAY_STORE_TESTER_URL = 'https://play.google.com/store/apps/details?id=com.el7lm.sangoub';
const CLARITY_STORAGE_KEY = 'sangoub_clarity_project_id';

const ID_KEY = 'capital-site-visitor-v1';
export const VISITOR_DAY_KEY = 'capital-site-visitor-day-v2';
let memoryId = '';

export function visitorDay() {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
}

export function classifyVisitorSource(href: string, referrer: string): VisitorSource {
  const url = new URL(href);
  const tagged = url.searchParams.get('utm_source')?.toLowerCase();
  if (['facebook', 'fb'].includes(tagged || '')) return 'facebook';
  if (['whatsapp', 'wa'].includes(tagged || '')) return 'whatsapp';
  if (['instagram', 'ig'].includes(tagged || '')) return 'instagram';
  if (['google', 'bing', 'search'].includes(tagged || '')) return 'search';
  if (tagged) return 'other';
  let ref: URL;
  try { ref = new URL(referrer); } catch { return 'direct'; }
  if (ref.origin === url.origin) return 'direct';
  const host = ref.hostname;
  const matches = (domain: string) => host === domain || host.endsWith('.' + domain);
  if (matches('facebook.com') || matches('fb.com')) return 'facebook';
  if (matches('whatsapp.com') || matches('wa.me')) return 'whatsapp';
  if (matches('instagram.com')) return 'instagram';
  if (matches('google.com') || matches('google.com.eg') || matches('bing.com') || matches('duckduckgo.com')) return 'search';
  return 'other';
}

export type DetailedChannel =
  | VisitorSource
  | 'mobile_app'
  | 'tiktok'
  | 'telegram'
  | 'youtube'
  | 'qr';

export function classifyDetailedChannel(
  href: string,
  referrer: string,
  isNative = false
): DetailedChannel {
  if (isNative) return 'mobile_app';
  let url: URL;
  try {
    url = new URL(href);
  } catch {
    return 'direct';
  }
  const tagged = url.searchParams.get('utm_source')?.toLowerCase() || '';
  if (['mobile_app', 'android_app', 'ios_app', 'play_store', 'app'].includes(tagged)) return 'mobile_app';
  if (['tiktok', 'tt'].includes(tagged)) return 'tiktok';
  if (['telegram', 'tg'].includes(tagged)) return 'telegram';
  if (['youtube', 'yt'].includes(tagged)) return 'youtube';
  if (['qr', 'flyer', 'print', 'event'].includes(tagged)) return 'qr';
  const base = classifyVisitorSource(href, referrer);
  if (base === 'other' && referrer) {
    try {
      const host = new URL(referrer).hostname;
      if (host === 'play.google.com' || host.endsWith('.play.google.com')) return 'mobile_app';
      if (host === 'tiktok.com' || host.endsWith('.tiktok.com')) return 'tiktok';
      if (host === 't.me' || host.endsWith('.t.me') || host === 'telegram.org') return 'telegram';
      if (host === 'youtube.com' || host === 'youtu.be' || host.endsWith('.youtube.com')) return 'youtube';
    } catch {}
  }
  return base;
}

export function getSavedClarityProjectId(): string {
  const envId = (import.meta as any)?.env?.VITE_CLARITY_PROJECT_ID;
  if (typeof envId === 'string' && envId.trim()) return envId.trim();
  try {
    return localStorage.getItem(CLARITY_STORAGE_KEY)?.trim() || '';
  } catch {
    return '';
  }
}

export function saveClarityProjectId(projectId: string) {
  try {
    const clean = projectId.trim();
    if (clean) localStorage.setItem(CLARITY_STORAGE_KEY, clean);
    else localStorage.removeItem(CLARITY_STORAGE_KEY);
  } catch {}
}

let clarityLoadedId = '';
export function initMicrosoftClarity(overrideId?: string, channel?: DetailedChannel) {
  if (typeof window === 'undefined' || typeof document === 'undefined') return;
  if (import.meta.env.DEV) return;
  const projectId = (overrideId || getSavedClarityProjectId()).trim();
  if (!projectId || !/^[a-z0-9]{6,20}$/i.test(projectId)) return;

  const w = window as any;
  if (clarityLoadedId !== projectId && !w.clarity) {
    clarityLoadedId = projectId;
    w.clarity =
      w.clarity ||
      function (...args: any[]) {
        (w.clarity.q = w.clarity.q || []).push(args);
      };
    const script = document.createElement('script');
    script.async = true;
    script.src = `https://www.clarity.ms/tag/${projectId}`;
    document.head.appendChild(script);
  }
  try {
    const platform = Capacitor.isNativePlatform() ? Capacitor.getPlatform() : 'web';
    w.clarity?.('set', 'platform', platform);
    if (channel) w.clarity?.('set', 'channel', channel);
  } catch {}
}

let firstSource: VisitorSource | undefined, sourceDay = '';
function source() {
  if (sourceDay !== visitorDay()) { firstSource = undefined; sourceDay = visitorDay(); }
  if (firstSource) return firstSource;
  const key = 'capital-site-source-' + visitorDay();
  try {
    const stored = sessionStorage.getItem(key);
    if (['facebook', 'whatsapp', 'instagram', 'search', 'other', 'direct'].includes(stored || '')) {
      return firstSource = stored as VisitorSource;
    }
  } catch { /* Memory fallback. */ }
  firstSource = classifyVisitorSource(location.href, document.referrer);
  try { sessionStorage.setItem(key, firstSource); } catch { /* Memory fallback. */ }
  return firstSource;
}

async function hashVisitorId(rawId: string): Promise<string> {
  try {
    const enc = new TextEncoder().encode(rawId.toLowerCase());
    const hashBuf = await crypto.subtle.digest('SHA-256', enc);
    return Array.from(new Uint8Array(hashBuf))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  } catch {
    // Basic fallback hash for environments without crypto.subtle
    let hash = 0;
    for (let i = 0; i < rawId.length; i++) {
      hash = (hash << 5) - hash + rawId.charCodeAt(i);
      hash |= 0;
    }
    return Math.abs(hash).toString(16).padStart(64, '0');
  }
}

export async function recordSiteAnalytics(event?: VisitorEvent) {
  try {
    let id = memoryId;
    try { id = localStorage.getItem(ID_KEY) || id; } catch { /* Memory fallback. */ }
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id)) id = crypto.randomUUID();
    memoryId = id;
    try { localStorage.setItem(ID_KEY, id); } catch { /* Memory fallback. */ }
    const day = visitorDay();
    const isNative = Capacitor.isNativePlatform();
    const currentSource = source();
    const detailedChannel = classifyDetailedChannel(
      typeof location !== 'undefined' ? location.href : 'https://sangoub.el7lm.com/',
      typeof document !== 'undefined' ? document.referrer : '',
      isNative
    );
    const apiSource =
      detailedChannel === 'tiktok' ||
      detailedChannel === 'telegram' ||
      detailedChannel === 'youtube' ||
      detailedChannel === 'qr'
        ? detailedChannel
        : currentSource;
    const platform: 'web' | 'android' | 'ios' = isNative
      ? Capacitor.getPlatform() === 'ios'
        ? 'ios'
        : 'android'
      : 'web';
    initMicrosoftClarity(undefined, detailedChannel);

    let recordedSuccess = false;

    // 1. Try sending via API endpoint first
    try {
      const response = await fetch('/api/visitors', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          visitorId: id,
          source: apiSource,
          platform,
          ...(event ? { event } : {}),
        }),
        keepalive: true,
        signal: AbortSignal.timeout(5000),
      });
      if (response.ok) {
        recordedSuccess = true;
      }
    } catch {
      // API not available on static hosting, fall back to direct Supabase RPC
    }

    // 2. Direct Supabase Fallback (Guarantees tracking works on any static/serverless deployment)
    if (!recordedSuccess) {
      try {
        const hash = await hashVisitorId(id);
        const { error } = await supabase.rpc('record_sangoub_site_visit', {
          p_hash: hash,
          p_day: day,
          p_source: currentSource || 'direct',
          p_event: event || null,
        });
        if (!error) {
          recordedSuccess = true;
        }
      } catch (err) {
        console.warn('Direct Supabase visitor tracking notice:', err);
      }
    }

    if (recordedSuccess) {
      try { localStorage.setItem(VISITOR_DAY_KEY, day); } catch { /* Memory fallback. */ }
    }
    return recordedSuccess;
  } catch {
    return false;
  }
}

const recorded = new Set<string>(), pending = new Set<string>();
/** Unique browser/day events only; no customer, order, product, address, or payment data. */
export function trackSiteEvent(event: VisitorEvent) {
  const key = visitorDay() + ':' + event;
  if (recorded.has(key) || pending.has(key)) return;
  pending.add(key);
  void recordSiteAnalytics(event).then((ok) => {
    pending.delete(key);
    if (ok) recorded.add(key);
  });
}
