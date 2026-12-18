import handler from '../../server/handlers/customer-emails.ts';
import { dispatchExpress, type PagesRequestContext } from './_express.ts';

export function onRequest(context: PagesRequestContext) {
  return dispatchExpress(context, handler, ['POST']);
}
