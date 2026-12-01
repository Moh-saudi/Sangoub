import handler from '../../server/handlers/customer-account.ts';
import { dispatchExpress } from './_express.ts';
export function onRequest(context: { request: Request }) {
  return dispatchExpress(context, handler, ['POST']);
}
