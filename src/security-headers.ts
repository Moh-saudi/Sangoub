export const CSP_POLICY =
  "default-src 'self'; img-src 'self' data: blob: https:; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' data: https://fonts.gstatic.com; script-src 'self' https://tracker.metricool.com https://*.clarity.ms https://www.merchant.geidea.net; worker-src 'self' blob:; connect-src 'self' https://fonts.googleapis.com https://fonts.gstatic.com https://tvnsqatkaqyubeznhnmu.supabase.co wss://tvnsqatkaqyubeznhnmu.supabase.co https://*.googleapis.com https://*.firebaseio.com https://nominatim.openstreetmap.org https://router.project-osrm.org https://api.merchant.geidea.net https://www.el7lm.com https://*.clarity.ms https://tracker.metricool.com https://*.r2.cloudflarestorage.com; frame-src 'self' https://www.merchant.geidea.net https://www.google.com; frame-ancestors 'self'";

export const SECURITY_HEADERS: Record<string, string> = {
  "X-Frame-Options": "SAMEORIGIN",
  "Referrer-Policy": "strict-origin-when-cross-origin",
  "Permissions-Policy": "camera=(), microphone=(), geolocation=(self)",
  "Content-Security-Policy": CSP_POLICY,
};

export function withSecurityHeaders(response: Response): Response {
  // Responses from fetch() or ASSETS can be immutable, so clone into a mutable Response.
  const newResponse = new Response(response.body, response);
  for (const [name, value] of Object.entries(SECURITY_HEADERS)) {
    // Payment pages set a nonce-based CSP and a stricter referrer policy.
    if (!newResponse.headers.has(name)) newResponse.headers.set(name, value);
  }
  return newResponse;
}
