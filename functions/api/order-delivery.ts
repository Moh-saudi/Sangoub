import orderDeliveryHandler from '../../server/handlers/order-delivery.ts';
import { dispatchExpress } from './_express.ts';

export function onRequest(context: { request: Request }) {
  return dispatchExpress(context, orderDeliveryHandler, ['POST']);
}
