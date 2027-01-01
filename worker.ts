import { onRequest as apiNotFound } from './functions/api/[[path]].ts';
import { onRequest as adminData } from './functions/api/admin-data.ts';
import { onRequest as adminUsers } from './functions/api/admin-users.ts';
import { onRequest as appContent } from './functions/api/app-content.ts';
import { onRequest as callCenter } from './functions/api/call-center.ts';
import { onRequest as catalogImages } from './functions/api/catalog-images.ts';
import { onRequest as customerAccount } from './functions/api/customer-account.ts';
import { onRequest as geideaCallback } from './functions/api/geidea/callback.ts';
import { onRequest as geideaCheckout } from './functions/api/geidea/checkout.ts';
import { onRequest as geideaSession } from './functions/api/geidea/session.ts';
import { onRequest as geideaReturn } from './functions/api/geidea/return.ts';
import { onRequest as gemini } from './functions/api/gemini/[action].ts';
import { onRequest as notifications } from './functions/api/notifications.ts';
import { onRequest as operations } from './functions/api/operations.ts';
import { onRequest as orderDelivery } from './functions/api/order-delivery.ts';
import { onRequest as orders } from './functions/api/orders.ts';
import { onRequest as osm } from './functions/api/osm/[action].ts';
import { onRequest as partnerApplication } from './functions/api/partner-application.ts';
import { onRequest as authEmailStatus } from './functions/api/auth-email-status.ts';
import { onRequest as customerEmails } from './functions/api/customer-emails.ts';
import { onRequest as jobApplication } from './functions/api/job-application.ts';
import { onRequest as userAvatar } from './functions/api/user-avatar.ts';
import { onRequest as visitors } from './functions/api/visitors.ts';
import {
  buildRobotsTxt,
  buildSitemapXml,
  fetchActiveStoresForSeo,
  injectSeoIntoHtml,
  normalizeSiteOrigin,
  resolveSeoMeta,
} from './server/seo.ts';
import type { TransferReceiptBucket } from './server/transferPayments.ts';
import { withSecurityHeaders } from './src/security-headers.ts';
import { isStoreAppPath, STORE_APP_HEADERS, STORE_APP_INDEX } from './server/storeAppPages.ts';
import { authConfirmRedirect } from './server/authConfirmRedirect.ts';
import {
  handleGoogleOAuthCallback,
  handleGoogleOAuthStart,
  handleGoogleOAuthStatus,
} from './server/handlers/google-oauth.ts';
import { handleUnsubscribe, unsubscribeSecret } from './server/emailUnsubscribe.ts';
import { supabaseAdminClient } from './server/supabaseAdmin.ts';
import { runDispatchSweep } from './server/dispatchSweep.ts';

type Env = {
  ASSETS: { fetch(request: Request): Promise<Response> };
  CATALOG_IMAGES: Parameters<typeof catalogImages>[0]['env']['CATALOG_IMAGES'];
  SANGOUB_GEIDEA_ENABLED?: string;
  PAYMENT_RECEIPTS?: TransferReceiptBucket;
  APP_URL?: string;
  RESEND_API_KEY?: string;
  AUTH_EMAIL_LIMITER?: { limit(options: { key: string }): Promise<{ success: boolean }> };
  RESEND_FROM_EMAIL?: string;
  SUPABASE_URL?: string;
  SUPABASE_PUBLISHABLE_KEY?: string;
  GOOGLE_CLIENT_ID?: string;
  GOOGLE_CLIENT_SECRET?: string;
};

type Execution = { waitUntil(task: Promise<unknown>): void };
type Handler = (context: {
  request: Request;
  env: Env;
  waitUntil?: Execution['waitUntil'];
}) => Response | Promise<Response>;

const apiRoutes = new Map<string, Handler>([
  ['/api/admin-data', adminData],
  ['/api/admin-users', adminUsers],
  ['/api/app-content', appContent],
  ['/api/call-center', callCenter],
  ['/api/catalog-images', catalogImages],
  ['/api/customer-account', customerAccount],
  ['/api/geidea/callback', geideaCallback],
  ['/api/geidea/checkout', geideaCheckout],
  ['/api/geidea/session', geideaSession],
  ['/api/geidea/return', geideaReturn],
  ['/api/notifications', notifications],
  ['/api/operations', operations],
  ['/api/order-delivery', orderDelivery],
  ['/api/orders', orders],
  ['/api/partner-application', partnerApplication],
  ['/api/auth/email-status', authEmailStatus],
  ['/api/customer-emails', customerEmails],
  ['/api/job-application', jobApplication],
  ['/api/user-avatar', userAvatar],
  ['/api/visitors', visitors],
]);

function withNoIndexHeader(response: Response): Response {
  const res = new Response(response.body, response);
  res.headers.set('X-Robots-Tag', 'noindex, nofollow');
  return res;
}

export default {
  async fetch(request: Request, env: Env, execution?: Execution): Promise<Response> {
    const url = new URL(request.url);
    const { pathname } = url;
    const origin = normalizeSiteOrigin(env.APP_URL || url.origin);

    if (pathname === '/api/email/unsubscribe' && (request.method === 'GET' || request.method === 'POST')) {
      const response = await handleUnsubscribe(request, {
        secret: unsubscribeSecret(),
        async record(email) {
          const { error } = await supabaseAdminClient()
            .from('email_unsubscribes')
            .upsert({ email }, { onConflict: 'email', ignoreDuplicates: true });
          if (error) throw error;
        },
      });
      return withSecurityHeaders(response);
    }
    if (pathname === '/auth/confirm' && (request.method === 'GET' || request.method === 'HEAD')) {
      const supabaseUrl = env.SUPABASE_URL || 'https://tvnsqatkaqyubeznhnmu.supabase.co';
      return authConfirmRedirect(url, supabaseUrl, origin);
    }
    if (
      (pathname === '/qr' || pathname === '/event' || pathname.startsWith('/qr/')) &&
      (request.method === 'GET' || request.method === 'HEAD')
    ) {
      const target = new URL('/', origin);
      target.searchParams.set('utm_source', 'qr');
      if (pathname.startsWith('/qr/')) {
        const slug = pathname.slice(4).trim().replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 40);
        if (slug) target.searchParams.set('utm_campaign', slug);
      } else if (pathname === '/event') {
        target.searchParams.set('utm_campaign', 'event');
      }
      return new Response(null, {
        status: 302,
        headers: {
          Location: target.href,
          'Cache-Control': 'no-store',
          'X-Robots-Tag': 'noindex, nofollow',
        },
      });
    }
    if (pathname === '/api/auth/google/status' && (request.method === 'GET' || request.method === 'HEAD')) {
      return withSecurityHeaders(handleGoogleOAuthStatus(env));
    }
    if (pathname === '/api/auth/google/start' && request.method === 'GET') {
      const response = await handleGoogleOAuthStart(request, env, origin);
      return withSecurityHeaders(response);
    }
    if (pathname === '/api/auth/google/callback' && request.method === 'GET') {
      const response = await handleGoogleOAuthCallback(request, env, origin);
      return withSecurityHeaders(response);
    }
    if (pathname === '/api/osm/search' || pathname === '/api/osm/route') {
      const { ASSETS, CATALOG_IMAGES, ...osmEnv } = env;
      const response = await osm({ request, env: osmEnv, params: { action: pathname.slice('/api/osm/'.length) } });
      return withSecurityHeaders(withNoIndexHeader(response));
    }
    if (pathname === '/api/gemini/read-list' || pathname === '/api/gemini/list-voice' || pathname === '/api/gemini/speak') {
      const response = await gemini({ request, env, params: { action: pathname.slice('/api/gemini/'.length) } });
      return withSecurityHeaders(withNoIndexHeader(response));
    }
    const handler = apiRoutes.get(pathname);
    if (handler) {
      const response = await handler({ request, env, waitUntil: execution?.waitUntil.bind(execution) });
      return withSecurityHeaders(withNoIndexHeader(response));
    }

    if (pathname === '/api' || pathname.startsWith('/api/')) {
      return withSecurityHeaders(withNoIndexHeader(apiNotFound({ request })));
    }

    if (pathname === '/sitemap.xml' && (request.method === 'GET' || request.method === 'HEAD')) {
      const stores = await fetchActiveStoresForSeo(env);
      const xml = buildSitemapXml(stores, origin);
      const headers = new Headers({
        'Content-Type': 'application/xml; charset=utf-8',
        'Cache-Control': 'public, max-age=3600, s-maxage=3600',
      });
      return withSecurityHeaders(
        new Response(request.method === 'HEAD' ? null : xml, { status: 200, headers })
      );
    }

    if (pathname === '/robots.txt' && (request.method === 'GET' || request.method === 'HEAD')) {
      const txt = buildRobotsTxt(origin);
      const headers = new Headers({
        'Content-Type': 'text/plain; charset=utf-8',
        'Cache-Control': 'public, max-age=86400',
      });
      return withSecurityHeaders(
        new Response(request.method === 'HEAD' ? null : txt, { status: 200, headers })
      );
    }

    if ((request.method === 'GET' || request.method === 'HEAD') && isStoreAppPath(pathname)) {
      // The storefront is the customer app built for the browser. Without that
      // build (it failed or was skipped) the React store below keeps serving.
      const appPage = await env.ASSETS.fetch(new Request(new URL(STORE_APP_INDEX, origin), { method: 'GET' }));
      if (appPage.ok && appPage.headers.get('content-type')?.includes('text/html')) {
        const stores =
          pathname === '/stores' || pathname.startsWith('/stores/')
            ? await fetchActiveStoresForSeo(env)
            : [];
        const meta = resolveSeoMeta(pathname, origin, stores);
        const headers = new Headers(appPage.headers);
        headers.delete('content-length');
        for (const [name, value] of Object.entries(STORE_APP_HEADERS)) headers.set(name, value);
        if (meta.isNoIndex) headers.set('X-Robots-Tag', 'noindex, nofollow');
        if (request.method === 'HEAD') {
          return withSecurityHeaders(new Response(null, { status: 200, headers }));
        }
        const html = injectSeoIntoHtml(await appPage.text(), meta);
        return withSecurityHeaders(new Response(html, { status: 200, headers }));
      }
    }

    const assetResponse = await env.ASSETS.fetch(request);
    if (assetResponse.headers.get('content-type')?.includes('text/html')) {
      const stores =
        pathname === '/stores' || pathname.startsWith('/stores/')
          ? await fetchActiveStoresForSeo(env)
          : [];
      const meta = resolveSeoMeta(pathname, origin, stores);
      const headers = new Headers(assetResponse.headers);
      headers.delete('content-length');
      if (meta.isNoIndex) {
        headers.set('X-Robots-Tag', 'noindex, nofollow');
      }
      if (request.method === 'HEAD') {
        return withSecurityHeaders(new Response(null, { status: assetResponse.status, headers }));
      }
      const html = await assetResponse.text();
      const seoHtml = injectSeoIntoHtml(html, meta);
      return withSecurityHeaders(new Response(seoHtml, { status: assetResponse.status, headers }));
    }

    return withSecurityHeaders(assetResponse);
  },

  // Every minute: keep looking for couriers for the orders still waiting.
  async scheduled(_event: unknown, _env: Env, execution?: Execution): Promise<void> {
    const sweep = runDispatchSweep(supabaseAdminClient())
      .catch(error => console.warn('Dispatch sweep failed:', error?.message || error));
    if (execution) execution.waitUntil(sweep);
    await sweep;
  },
};
