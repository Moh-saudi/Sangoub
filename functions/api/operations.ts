import operationsHandler from '../../server/handlers/operations.ts';
import { dispatchExpress, type PagesRequestContext } from './_express.ts';

export function onRequest(context: PagesRequestContext) {
  return dispatchExpress(context, operationsHandler, ['POST']);
}
