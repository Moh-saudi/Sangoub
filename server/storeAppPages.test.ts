import assert from 'node:assert/strict';
import test from 'node:test';
import { isStoreAppPath, STORE_APP_CSP } from './storeAppPages.ts';

test('customer addresses open the app storefront', () => {
  for (const path of ['/', '/stores', '/stores/', '/stores/abc', '/offers', '/my-orders', '/account',
    '/product/abc', '/products/abc', '/checkout/success', '/cart', '/login']) {
    assert.equal(isStoreAppPath(path), true, path);
  }
});

test('staff, legal, area and payment pages stay on the React site', () => {
  for (const path of ['/admin', '/admin/x', '/merchant', '/courier', '/kitchen', '/call-center', '/finance',
    '/privacy', '/terms', '/policies/privacy', '/careers', '/delivery', '/delivery/new-capital',
    '/checkout/failed', '/auth/confirm', '/api/orders', '/store-app/index.html', '/storesx']) {
    assert.equal(isStoreAppPath(path), false, path);
  }
});

test('the app page allows WebAssembly but no script from elsewhere', () => {
  assert.match(STORE_APP_CSP, /script-src 'self' 'wasm-unsafe-eval';/);
  assert.doesNotMatch(STORE_APP_CSP, /'unsafe-eval'/);
});
