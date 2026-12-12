import { AdminError } from './adminRequest.ts';
import { validateLaunchPopupInput, type LaunchPopup } from '../src/lib/launchPopupRules.ts';

export { activeLaunchPopup, type LaunchPopup } from '../src/lib/launchPopupRules.ts';

/** Server wrapper: a form error becomes a 400 for the dashboard. */
export function validateLaunchPopup(input: any, now = Date.now()): LaunchPopup {
  try {
    return validateLaunchPopupInput(input, now);
  } catch (error: any) {
    throw new AdminError(400, error?.message || 'حقول النافذة غير صالحة.');
  }
}
