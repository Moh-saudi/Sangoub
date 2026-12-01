import ordersHandler from '../../../server/handlers/orders.ts';
import { dispatchExpress, type PagesRequestContext } from '../_express.ts';

export function onRequest(context: PagesRequestContext) {
  return dispatchExpress(context, (request, response) => {
    if (!request.body || typeof request.body !== 'object' || Array.isArray(request.body)) {
      return response.status(400).json({ error: 'مرجع الطلب غير صالح.' });
    }

    // Resolve the owner and stored amount through the shared order handler.
    return ordersHandler({
      ...request,
      body: { action: 'payment-session', orderId: request.body.orderId, returnToApp: request.body.returnToApp === true },
    }, response);
  }, ['POST']);
}
