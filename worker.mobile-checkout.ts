import { onRequest as orders } from './functions/api/orders.ts';
import { onRequest as adminData } from './functions/api/admin-data.ts';
import { onRequest as adminUsers } from './functions/api/admin-users.ts';
import { onRequest as appContent } from './functions/api/app-content.ts';
import { onRequest as catalogImages } from './functions/api/catalog-images.ts';
import { onRequest as customerAccount } from './functions/api/customer-account.ts';
import { onRequest as checkout } from './functions/api/geidea/checkout.ts';
import { onRequest as session } from './functions/api/geidea/session.ts';
import { onRequest as paymentReturn } from './functions/api/geidea/return.ts';
import { onRequest as callback } from './functions/api/geidea/callback.ts';
import { onRequest as notifications } from './functions/api/notifications.ts';
import { onRequest as operations } from './functions/api/operations.ts';
import { onRequest as orderDelivery } from './functions/api/order-delivery.ts';
import { onRequest as osm } from './functions/api/osm/[action].ts';
import { onRequest as partnerApplication } from './functions/api/partner-application.ts';
import { onRequest as authEmailStatus } from './functions/api/auth-email-status.ts';
import { onRequest as customerEmails } from './functions/api/customer-emails.ts';
import { onRequest as userAvatar } from './functions/api/user-avatar.ts';
import type { PagesRequestContext } from './functions/api/_express.ts';
import { withSecurityHeaders } from './src/security-headers.ts';
import { supabaseAdminClient } from './server/supabaseAdmin.ts';
import { runDispatchSweep } from './server/dispatchSweep.ts';
import { tellMissed } from './server/courierMissed.ts';

type Env = NonNullable<PagesRequestContext['env']> & {
  CATALOG_IMAGES: Parameters<typeof catalogImages>[0]['env']['CATALOG_IMAGES'];
};
type Context = PagesRequestContext & { env: Env };

const routes = new Map<string, (context: Context) => Response | Promise<Response>>([
  ['/api/orders', orders],
  ['/api/admin-data', adminData],
  ['/api/admin-users', adminUsers],
  ['/api/app-content', appContent],
  ['/api/catalog-images', catalogImages],
  ['/api/customer-account', customerAccount],
  ['/api/geidea/checkout', checkout],
  ['/api/geidea/session', session],
  ['/api/geidea/return', paymentReturn],
  ['/api/geidea/callback', callback],
  ['/api/notifications', notifications],
  ['/api/operations', operations],
  ['/api/order-delivery', orderDelivery],
  ['/api/osm/search', mapRequest('search')],
  ['/api/osm/route', mapRequest('route')],
  ['/api/partner-application', partnerApplication],
  ['/api/auth/email-status', authEmailStatus],
  ['/api/customer-emails', customerEmails],
  ['/api/user-avatar', userAvatar],
]);

function mapRequest(action: 'search' | 'route') {
  return ({ request, env }: Context) => {
    const { CATALOG_IMAGES, PAYMENT_RECEIPTS, ...osmEnv } = env;
    return osm({ request, env: osmEnv, params: { action } });
  };
}

export default {
  async fetch(
    request: Request,
    env: Env,
    execution: { waitUntil(task: Promise<unknown>): void },
  ): Promise<Response> {
    const handler = routes.get(new URL(request.url).pathname);
    if (!handler) return new Response(null, { status: 404 });
    return withSecurityHeaders(await handler({ request, env, waitUntil: execution.waitUntil.bind(execution) }));
  },

  // Every minute: keep looking for couriers for the orders still waiting.
  // It lives here because this worker holds the Firebase keys; on `sangoub`
  // every repeated notification failed.
  async scheduled(_event: unknown, _env: Env, execution?: { waitUntil(task: Promise<unknown>): void }): Promise<void> {
    const sweep = runDispatchSweep(supabaseAdminClient())
      .catch(error => console.warn('Dispatch sweep failed:', error?.message || error));
    const missed = tellMissed(supabaseAdminClient())
      .catch(error => console.warn('Missed orders messages failed:', error?.message || error));
    const work = Promise.all([sweep, missed]);
    if (execution) execution.waitUntil(work);
    await work;
  },
};
