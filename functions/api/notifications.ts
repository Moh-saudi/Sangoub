import notificationsHandler from '../../server/handlers/notifications.ts';
import { dispatchExpress, type PagesRequestContext } from './_express.ts';

export function onRequest(context: PagesRequestContext) {
  return dispatchExpress(context, notificationsHandler, ['GET', 'POST']);
}
