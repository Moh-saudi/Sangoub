import callbackHandler from '../../../api/geidea/callback.ts';
import { GeideaGateway } from '../../../server/integrations.ts';
import {
  dispatchExpress,
  pagesCheckoutCapabilities,
  type PagesRequestContext,
} from '../_express.ts';

export function onRequest(context: PagesRequestContext) {
  return dispatchExpress(context, (request, response) => {
    if (!pagesCheckoutCapabilities(context).geideaEnabled || !GeideaGateway.isConfigured()) {
      return response.status(503).json({ error: 'تأكيد سداد جيديا غير مهيأ في هذه البيئة.' });
    }

    // The shared handler verifies the transaction with Geidea before updating Supabase.
    return callbackHandler(request, response);
  }, ['POST']);
}
