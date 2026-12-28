import test from 'node:test';
import assert from 'node:assert/strict';
import { productHasNoImage } from './productImage.ts';

test('a product shown with a placeholder still counts as having no image', () => {
  assert.equal(productHasNoImage({ imageUrl: '/brand/sangoub-market-logo.jpg', imageMissing: true }), true);
  assert.equal(productHasNoImage({ imageUrl: '' }), true);
  assert.equal(productHasNoImage({ imageUrl: 'https://cdn.example/p.webp', imageMissing: false }), false);
});
