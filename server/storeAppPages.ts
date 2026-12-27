// The customer storefront on the site is the Flutter app (mobile_app) built for
// the browser into /store-app/. These addresses open it; every other page
// (admin, merchant, courier, legal, careers, area pages, checkout) stays React.
const STORE_APP_EXACT = new Set([
  '/', '/stores', '/offers', '/account', '/profile', '/settings', '/addresses',
  '/orders', '/my-orders', '/track', '/cart', '/login', '/register', '/checkout/success',
]);
const STORE_APP_PREFIXES = ['/stores/', '/products/', '/product/'];

export const STORE_APP_INDEX = '/store-app/index.html';

export function isStoreAppPath(pathname: string): boolean {
  const path = pathname.length > 1 ? pathname.replace(/\/+$/, '') : pathname;
  return STORE_APP_EXACT.has(path) || STORE_APP_PREFIXES.some((prefix) => path.startsWith(prefix));
}

// The app draws with WebAssembly, loads its fonts from Google Fonts, reads
// recorded voice from blob: addresses and shows OpenStreetMap tiles.
export const STORE_APP_CSP =
  "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: https:; font-src 'self' data: https://fonts.gstatic.com; connect-src 'self' blob: data: https://fonts.googleapis.com https://fonts.gstatic.com https://tvnsqatkaqyubeznhnmu.supabase.co wss://tvnsqatkaqyubeznhnmu.supabase.co https://tile.openstreetmap.org https://images.unsplash.com https://*.r2.cloudflarestorage.com; worker-src 'self' blob:; manifest-src 'self'; frame-src 'none'; object-src 'none'; base-uri 'self'; frame-ancestors 'self'";

export const STORE_APP_HEADERS: Record<string, string> = {
  'Content-Security-Policy': STORE_APP_CSP,
  // The voice shopping list records from the microphone.
  'Permissions-Policy': 'camera=(), microphone=(self), geolocation=(self)',
  'Cache-Control': 'no-cache, max-age=0, must-revalidate',
};
