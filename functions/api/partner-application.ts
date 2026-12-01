import handler from '../../server/handlers/partner-application.ts';
import { dispatchExpress, type PagesRequestContext } from './_express.ts';

export function onRequest(context: PagesRequestContext) {
  const headers = new Headers(context.request.headers);
  headers.set('Host', new URL(context.request.url).host);
  const request = new Request(context.request, { headers });
  return dispatchExpress({ ...context, request }, handler, ['POST']);
}
