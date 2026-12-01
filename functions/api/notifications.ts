import notificationsHandler from '../../server/handlers/notifications.ts';
import { dispatchExpress } from './_express.ts';

export function onRequest(context: { request: Request }) {
  return dispatchExpress(context, notificationsHandler, ['GET', 'POST']);
}
