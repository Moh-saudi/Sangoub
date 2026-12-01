import adminDataHandler from '../../server/handlers/admin-data.ts';
import { dispatchExpress, type PagesRequestContext } from './_express.ts';

export function onRequest(context: PagesRequestContext) {
  return dispatchExpress(context, adminDataHandler, ['POST']);
}
