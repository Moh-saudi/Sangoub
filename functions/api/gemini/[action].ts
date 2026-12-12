import geminiHandler from '../../../api/gemini/[action].ts';
import { dispatchExpress, type PagesRequestContext } from '../_express.ts';

export function onRequest(context: PagesRequestContext & { params: { action: string } }) {
  if (!['read-list', 'list-voice', 'speak'].includes(context.params.action)) {
    return new Response(null, { status: 404 });
  }
  return dispatchExpress(context, (request, response) => {
    request.params.action = context.params.action;
    return geminiHandler(request, response);
  }, ['POST']);
}
