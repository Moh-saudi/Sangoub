import test from 'node:test';
import assert from 'node:assert/strict';
import {
  SLIDER_BANNER_SPEC,
  validateBannerDimensions,
  validateBannerFileMetadata,
} from './bannerDimensions';

test('accepts standard 2:1 and within-tolerance banner dimensions', () => {
  for (const [w, h] of [
    [1600, 800],
    [1200, 600],
    [800, 400],
    [1600, 840],
    [1600, 760],
  ]) {
    const res = validateBannerDimensions(w, h);
    assert.equal(res.valid, true, `expected ${w}x${h} to be valid`);
    assert.equal(res.error, undefined);
  }
});

test('rejects undersized banner dimensions', () => {
  const res = validateBannerDimensions(600, 300);
  assert.equal(res.valid, false);
  assert.match(res.error || '', /600×300/);
  assert.match(res.error || '', /800×400/);
  assert.match(res.error || '', /1600×800/);
});

test('rejects vertical, square, 16:9, and ultra-wide 3:1 dimensions', () => {
  for (const [w, h] of [
    [1080, 1350],
    [1080, 1080],
    [1600, 900],
    [1600, 533],
  ]) {
    const res = validateBannerDimensions(w, h);
    assert.equal(res.valid, false, `expected ${w}x${h} to be rejected`);
    assert.match(res.error || '', /2:1/);
    assert.match(res.error || '', /1600×800/);
  }
});

test('rejects invalid or non-finite dimensions', () => {
  assert.equal(validateBannerDimensions(0, 800).valid, false);
  assert.equal(validateBannerDimensions(1600, -1).valid, false);
  assert.equal(validateBannerDimensions(Number.NaN, 800).valid, false);
});

test('validates banner file MIME types and file size limit', () => {
  assert.equal(validateBannerFileMetadata({ type: 'image/webp', size: 1024 }).valid, true);
  assert.equal(validateBannerFileMetadata({ type: 'image/png', size: 1024 }).valid, true);
  assert.equal(validateBannerFileMetadata({ type: 'image/jpeg', size: 1024 }).valid, true);
  assert.equal(validateBannerFileMetadata({ type: '', size: 1024 }).valid, true);

  const svgRes = validateBannerFileMetadata({ type: 'image/svg+xml', size: 1024 });
  assert.equal(svgRes.valid, false);
  assert.match(svgRes.error || '', /JPG|PNG|WebP/);

  const gifRes = validateBannerFileMetadata({ type: 'image/gif', size: 1024 });
  assert.equal(gifRes.valid, false);

  const bigRes = validateBannerFileMetadata({
    type: 'image/webp',
    size: SLIDER_BANNER_SPEC.maxFileSizeBytes + 1,
  });
  assert.equal(bigRes.valid, false);
  assert.match(bigRes.error || '', /5 ميجا/);
});
