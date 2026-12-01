import appContentHandler from '../../server/handlers/app-content.ts';
import { dispatchExpress, type PagesRequestContext } from './_express.ts';

export function onRequest(context: PagesRequestContext) {
  return dispatchExpress(context, appContentHandler, ['GET', 'POST']);
}
