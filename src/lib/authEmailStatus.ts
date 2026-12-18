import { apiUrl } from './apiUrl';

export type EmailStatus = 'registered' | 'unregistered' | 'unknown';

export class EmailStatusLimitError extends Error {}

/** Asks the server whether an email has a Sangoub account. 'unknown' means the check could not run. */
export async function checkEmailStatus(email: string): Promise<EmailStatus> {
  let response: Response;
  try {
    response = await fetch(apiUrl('/api/auth/email-status'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email }),
    });
  } catch {
    return 'unknown';
  }
  const result = await response.json().catch(() => ({}));
  if (response.status === 429) {
    throw new EmailStatusLimitError(result.error || 'حاولت عدة مرات. انتظر 10 دقائق ثم حاول مرة أخرى.');
  }
  if (!response.ok || typeof result.registered !== 'boolean') return 'unknown';
  return result.registered ? 'registered' : 'unregistered';
}
