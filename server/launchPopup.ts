import { AdminError } from './adminRequest.ts';
import {
  deleteLaunchPopupFrom,
  saveLaunchPopupInto,
  validateLaunchPopupInput,
  type LaunchPopup,
} from '../src/lib/launchPopupRules.ts';

export { activeLaunchPopup, launchPopupList, type LaunchPopup } from '../src/lib/launchPopupRules.ts';

/** Server wrappers: a form error becomes a 400 for the dashboard. */
function asAdminError<T>(run: () => T): T {
  try {
    return run();
  } catch (error: any) {
    throw new AdminError(400, error?.message || 'حقول النافذة غير صالحة.');
  }
}

export function validateLaunchPopup(input: any, now = Date.now()): LaunchPopup {
  return asAdminError(() => validateLaunchPopupInput(input, now));
}

export function saveLaunchPopup(content: any, input: any, replaceId?: unknown, now = Date.now()): LaunchPopup {
  return asAdminError(() => saveLaunchPopupInto(content, input, replaceId, now));
}

export function deleteLaunchPopup(content: any, id: unknown) {
  asAdminError(() => deleteLaunchPopupFrom(content, id));
}
