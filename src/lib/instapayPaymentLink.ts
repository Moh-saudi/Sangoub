export function instapayPaymentLink(value: unknown): string | null {
  if (typeof value !== 'string' || value.length > 512) return null;
  try {
    const url = new URL(value.trim());
    if (url.origin === 'https://ipn.eg' && !url.username && !url.password &&
      /^\/S\/[A-Za-z0-9_.-]+\/instapay(?:\/[A-Za-z0-9_-]+)?\/?$/.test(url.pathname)) {
      return url.href;
    }
  } catch {
    return null;
  }
  return null;
}
