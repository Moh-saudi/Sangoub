import adminUsersHandler from '../../server/handlers/admin-users.ts';
import { dispatchExpress, type PagesRequestContext } from './_express.ts';

export function onRequest(context: PagesRequestContext) {
  return dispatchExpress(context, adminUsersHandler, ['POST']);
}
