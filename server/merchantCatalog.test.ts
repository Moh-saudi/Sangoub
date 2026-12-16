import test from 'node:test';
import assert from 'node:assert/strict';
import {
  getMerchantCategorySuggestions,
  isCategoryAllowedForStore,
  normalizeStoreVertical,
} from '../src/utils/catalogFiltering.ts';

test('normalizeStoreVertical classifies food, pharmacy, grocery, and general stores', () => {
  assert.equal(normalizeStoreVertical('restaurant', 'مطاعم وكشري'), 'food');
  assert.equal(normalizeStoreVertical('cafe', ''), 'food');
  assert.equal(normalizeStoreVertical('pharmacy', 'صيدلية وعناية طبية'), 'pharmacy');
  assert.equal(normalizeStoreVertical('supermarket', 'سوبر ماركت وهايبر'), 'grocery');
  assert.equal(normalizeStoreVertical('', ''), 'general');
});

test('food stores filter out medicines, cleaning, and non-food household categories', () => {
  assert.equal(isCategoryAllowedForStore('فطور', 'restaurant', 'مطاعم وكشري'), true);
  assert.equal(isCategoryAllowedForStore('سندوتشات', 'restaurant', 'مطاعم وكشري'), true);
  assert.equal(isCategoryAllowedForStore('مشروبات', 'restaurant', 'مطاعم وكشري'), true);
  assert.equal(isCategoryAllowedForStore('أدوية وصيدلية', 'restaurant', 'مطاعم وكشري'), false);
  assert.equal(isCategoryAllowedForStore('مستلزمات طبية', 'restaurant', 'مطاعم وكشري'), false);
  assert.equal(isCategoryAllowedForStore('منظفات وعناية بالمنزل', 'restaurant', 'مطاعم وكشري'), false);
});

test('pharmacy stores allow pharmacy/care categories and block meals', () => {
  assert.equal(isCategoryAllowedForStore('أدوية وصيدلية', 'pharmacy', ''), true);
  assert.equal(isCategoryAllowedForStore('مستلزمات طبية', 'pharmacy', ''), true);
  assert.equal(isCategoryAllowedForStore('العناية الشخصية', 'pharmacy', ''), true);
  assert.equal(isCategoryAllowedForStore('فطور', 'pharmacy', ''), false);
  assert.equal(isCategoryAllowedForStore('سندوتشات', 'pharmacy', ''), false);
});

test('grocery stores allow supermarket and household items while blocking pharmacy medicines', () => {
  assert.equal(isCategoryAllowedForStore('سوبر ماركت بالقطعة', 'supermarket', ''), true);
  assert.equal(isCategoryAllowedForStore('منظفات وعناية بالمنزل', 'supermarket', ''), true);
  assert.equal(isCategoryAllowedForStore('فطور', 'supermarket', ''), true);
  assert.equal(isCategoryAllowedForStore('أدوية وصيدلية', 'supermarket', ''), false);
});

test('getMerchantCategorySuggestions merges existing store categories with vertical presets without duplicates', () => {
  const suggestions = getMerchantCategorySuggestions('restaurant', 'مطاعم وكشري', [
    'فطور',
    'وجبات سورية',
  ]);
  assert.equal(suggestions.filter((c) => c === 'فطور').length, 1);
  assert.ok(suggestions.includes('وجبات سورية'));
  assert.ok(suggestions.includes('مشويات'));
});
