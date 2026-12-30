'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { normalizeSettings, pickPrinter, isSangoubUrl, pageHeightMicrons, ticketStyle } = require('./core');

const printers = [
  { name: 'XP-80C', isDefault: true },
  { name: 'Kitchen XP', isDefault: false },
];

test('settings fall back to their defaults', () => {
  assert.deepEqual(normalizeSettings(null), {
    kitchenPrinter: '', customerPrinter: '', autoKitchen: true, autoCustomer: false, openAtLogin: true,
    paperWidth: 80, scale: 100, sideMargin: 4,
  });
  assert.equal(normalizeSettings({ autoKitchen: 'yes', kitchenPrinter: 5 }).autoKitchen, true);
  assert.equal(normalizeSettings({ kitchenPrinter: 5 }).kitchenPrinter, '');
});

test('each ticket goes to the printer chosen for it', () => {
  const settings = { kitchenPrinter: 'Kitchen XP', customerPrinter: 'XP-80C' };
  assert.deepEqual(pickPrinter(settings, 'kitchen', printers), { name: 'Kitchen XP' });
  assert.deepEqual(pickPrinter(settings, 'customer', printers), { name: 'XP-80C' });
});

test('with one printer chosen, both tickets use it', () => {
  assert.deepEqual(pickPrinter({ kitchenPrinter: 'Kitchen XP', customerPrinter: '' }, 'customer', printers), { name: 'Kitchen XP' });
});

test('a chosen printer that is gone is reported, not swapped silently', () => {
  assert.match(pickPrinter({ kitchenPrinter: 'Old', customerPrinter: '' }, 'kitchen', printers).error, /Old/);
});

test('with nothing chosen the default printer is used', () => {
  assert.deepEqual(pickPrinter({ kitchenPrinter: '', customerPrinter: '' }, 'kitchen', printers), { name: 'XP-80C' });
  assert.ok(pickPrinter({ kitchenPrinter: '', customerPrinter: '' }, 'kitchen', []).error);
});

test('only Sangoub pages may print', () => {
  assert.equal(isSangoubUrl('https://sangoub.el7lm.com/merchant'), true);
  assert.equal(isSangoubUrl('https://sangoub.el7lm.com.evil.com/'), false);
  assert.equal(isSangoubUrl('http://sangoub.el7lm.com/'), false);
  assert.equal(isSangoubUrl('not a url'), false);
});

test('paper is as long as the ticket, within limits', () => {
  assert.equal(pageHeightMicrons(378), 103000);
  assert.equal(pageHeightMicrons(10), 40000);
  assert.equal(pageHeightMicrons(1e9), 2000000);
});

test('the paper settings stay within what a printer can take', () => {
  assert.deepEqual(
    (({ paperWidth, scale, sideMargin }) => ({ paperWidth, scale, sideMargin }))(
      normalizeSettings({ paperWidth: '72', scale: '87.6', sideMargin: 3 })),
    { paperWidth: 72, scale: 88, sideMargin: 3 });
  const wrong = normalizeSettings({ paperWidth: 100, scale: 400, sideMargin: -2 });
  assert.equal(wrong.paperWidth, 80);
  assert.equal(wrong.scale, 100);
  assert.equal(wrong.sideMargin, 4);
});

test('a zoomed ticket still fills the paper width exactly', () => {
  const style = ticketStyle({ paperWidth: 80, scale: 80, sideMargin: 4 });
  assert.match(style, /size: 80mm auto/);
  assert.match(style, /zoom: 0.8;/);
  // 100 mm zoomed to 80% prints as 80 mm, and the 5 mm margin as 4 mm.
  assert.match(style, /width: 100.00mm/);
  assert.match(style, /padding: 0 5.00mm/);
});
