import { onRequest as apiNotFound } from './functions/api/[[path]].ts';
import { onRequest as adminData } from './functions/api/admin-data.ts';
import { onRequest as adminUsers } from './functions/api/admin-users.ts';
import { onRequest as appContent } from './functions/api/app-content.ts';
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
import { onRequest as jobApplication } from './functions/api/job-application.ts';
import { onRequest as userAvatar } from './functions/api/user-avatar.ts';
import type { TransferReceiptBucket } from './server/transferPayments.ts';
import { withSecurityHeaders } from './src/security-headers.ts';

type Env = {
  ASSETS: { fetch(request: Request): Promise<Response> };
  CATALOG_IMAGES: Parameters<typeof catalogImages>[0]['env']['CATALOG_IMAGES'];
  SANGOUB_GEIDEA_ENABLED?: string;
  PAYMENT_RECEIPTS?: TransferReceiptBucket;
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
  ['/api/job-application', jobApplication],
  ['/api/user-avatar', userAvatar],
]);

export default {
  async fetch(request: Request, env: Env, execution?: Execution): Promise<Response> {
    const { pathname } = new URL(request.url);
    if (pathname === '/api/osm/search' || pathname === '/api/osm/route') {
      const { ASSETS, CATALOG_IMAGES, ...osmEnv } = env;
      const response = await osm({ request, env: osmEnv, params: { action: pathname.slice('/api/osm/'.length) } });
      return withSecurityHeaders(response);
    }
    if (pathname === '/api/gemini/read-list' || pathname === '/api/gemini/list-voice' || pathname === '/api/gemini/speak') {
      const response = await gemini({ request, env, params: { action: pathname.slice('/api/gemini/'.length) } });
      return withSecurityHeaders(response);
    }
    const handler = apiRoutes.get(pathname);
    if (handler) {
      const response = await handler({ request, env, waitUntil: execution?.waitUntil.bind(execution) });
      return withSecurityHeaders(response);
    }

    if (pathname === '/api' || pathname.startsWith('/api/')) {
      return withSecurityHeaders(apiNotFound({ request }));
    }
    const assetResponse = await env.ASSETS.fetch(request);
    if ((pathname === '/careers' || pathname === '/careers/') && assetResponse.headers.get('content-type')?.includes('text/html')) {
      const html = await assetResponse.text();
      const careersHtml = html
        .replace(/<title>[^<]*<\/title>/, '<title>انضم إلى فريق سنجوب | التوظيف</title>')
        .replace(/<meta property="og:title" content="[^"]*"\s*\/>/, '<meta property="og:title" content="انضم إلى فريق سنجوب | بوابة التوظيف" />')
        .replace(/<meta property="og:description" content="[^"]*"\s*\/>/, '<meta property="og:description" content="قدم الآن للعمل مع سنجوب: مندوب توصيل، محاسب، مبيعات، علاقات تجار، مشرفين، وتحضير منتجات." />')
        .replace(/<meta property="og:url" content="[^"]*"\s*\/>/, '<meta property="og:url" content="https://sangoub.el7lm.com/careers" />')
        .replace(/<meta name="twitter:description" content="[^"]*"\s*\/>/, '<meta name="twitter:description" content="قدم الآن للعمل مع سنجوب: مندوب توصيل، محاسب، مبيعات، علاقات تجار، مشرفين، وتحضير منتجات." />');
      const headers = new Headers(assetResponse.headers);
      headers.delete('content-length');
      return withSecurityHeaders(new Response(careersHtml, { status: assetResponse.status, headers }));
    }
    return withSecurityHeaders(assetResponse);
  },
};
