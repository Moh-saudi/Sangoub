import callCenterHandler from '../../server/handlers/call-center.ts';
import { dispatchExpress, type PagesRequestContext } from './_express.ts';

export function onRequest(context: PagesRequestContext) {
  return dispatchExpress(context, callCenterHandler, ['POST']);
}
