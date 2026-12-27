import assert from 'node:assert/strict';
import test from 'node:test';
import { arabicPath, mapHyperOneRow } from './hyperone.ts';
import arabic from './hyperone-categories-ar.json' with { type: 'json' };

const base = {
  'Product name': 'Al Serja Black Seeds Oil',
  SKU: '2399204000007',
  Brand: 'Al Serja',
  'Main category': 'Exclusive Deals',
  'Category path (deepest)': 'Exclusive Deals > Fresh Food Deals',
  'Price (EGP) as shown': 1744.13,
  'Old price (EGP) as shown': null,
  'Discount % (badge as shown)': null,
  'Availability (as shown)': 'In stock',
  'Units left': 1500,
  'Image file': '2399204000007.webp',
  Notes: null,
};

test('keeps the printed price and translates the category path', () => {
  const product = mapHyperOneRow(base, arabic);
  assert.equal(product.price, 1744.13);
  assert.equal(product.original_price, null);
  assert.deepEqual(product.category_path, ['عروض حصرية', 'عروض الأطعمة الطازجة']);
  assert.equal(product.category, 'عروض حصرية');
  assert.equal(product.is_available, true);
  assert.equal(product.stock_quantity, 1500);
  assert.equal(product.barcode, '2399204000007');
  assert.match(product.description, /الماركة: Al Serja/);
});

test('sold out products are not available and have no stock', () => {
  const product = mapHyperOneRow(
    { ...base, 'Availability (as shown)': 'Sold Out', 'Units left': 0, Notes: 'Sold Out on site (0 left)' },
    arabic,
  );
  assert.equal(product.is_available, false);
  assert.equal(product.stock_quantity, 0);
});

test('the special price note never changes the printed price', () => {
  const product = mapHyperOneRow(
    { ...base, 'Price (EGP) as shown': 120, Notes: 'API special_price 92.06 not applied to displayed price' },
    arabic,
  );
  assert.equal(product.price, 120);
  assert.equal(product.original_price, null);
});

test('a price range keeps the lowest price and states the range', () => {
  const product = mapHyperOneRow(
    { ...base, 'Price (EGP) as shown': 120, Notes: 'Price varies by variant: 120-350; site flag: new' },
    arabic,
  );
  assert.equal(product.price, 120);
  assert.match(product.description, /من 120 إلى 350 ج\.م/);
  assert.equal(product.badge, 'جديد');
});

test('discounts keep the old price and show the badge', () => {
  const product = mapHyperOneRow(
    { ...base, 'Price (EGP) as shown': 195, 'Old price (EGP) as shown': 390.01, 'Discount % (badge as shown)': -50, Notes: 'site flag: best seller' },
    arabic,
  );
  assert.equal(product.original_price, 390.01);
  assert.equal(product.badge, 'خصم 50%');
  assert.equal(product.is_popular, true);
});

test('an internal copy of a category merges with its Arabic name', () => {
  assert.deepEqual(
    arabicPath({ 'Main category': 'Pickles 01Sa', 'Category path (deepest)': 'Pickles 01Sa' }, arabic),
    ['مخللات'],
  );
  assert.throws(() => arabicPath({ 'Category path (deepest)': 'Unknown Thing' }, arabic), /No Arabic name/);
});
