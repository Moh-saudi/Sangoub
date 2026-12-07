import test from "node:test";
import assert from "node:assert/strict";
import type { Product, Store } from "../types";
import { availableOffers, compareOfferDiscount, compareOfferPlacement, hasProductOffer, nextOfferBoundary, productDiscountPercent, readProductOffer } from "./productOffers.ts";
import { encodeOfferTitle } from './offerMetadata.ts';

const product = { id: "offer", name: "وجبة", storeId: "open", price: 75, originalPrice: 100, inStock: true } as Product;
const stores = [{ id: "open", status: "open" }, { id: "closed", status: "closed" }] as Store[];

test("offers exclude invalid discounts, archived stock, and closed or missing stores", () => {
  const products = [product, ...[
    { id: "same", price: 100 }, { id: "higher", price: 120 }, { id: "no-original", originalPrice: undefined },
    { id: "invalid", originalPrice: NaN }, { id: "negative", price: -1 }, { id: "invalid-price", price: Infinity },
    { id: "archived", archived: true }, { id: "unavailable", inStock: false },
    { id: "closed", storeId: "closed" }, { id: "missing", storeId: "missing" },
  ].map(change => ({ ...product, ...change }))];
  assert.deepEqual(availableOffers(products, stores).map(item => item.id), ["offer"]);
  assert.equal(productDiscountPercent(product), 25);
  assert.equal(productDiscountPercent({ ...product, originalPrice: 0 }), 0);
  assert.equal(hasProductOffer({ ...product, price: 0 }), true);
});

test("price and store availability changes immediately update offer eligibility", () => {
  assert.equal(availableOffers([product], stores).length, 1);
  assert.equal(availableOffers([{ ...product, originalPrice: product.price }], stores).length, 0);
  assert.equal(availableOffers([product], [{ ...stores[0], status: "busy" }]).length, 0);
  assert.equal(availableOffers([{ ...product, price: 50 }], stores)[0].price, 50);
});

test('embedded offer metadata controls customer visibility and Cairo offer dates', () => {
  const offer = readProductOffer({
    offer_title: encodeOfferTitle('عرض التوفير', {
      status: 'approved', placement: 'both_top', priority: 2,
      start: '2026-12-04', end: '2026-12-04',
      submittedAt: '2026-11-30T09:00:00Z', approvedAt: '2026-12-03T09:00:00Z',
    }),
    offer_status: 'rejected',
  }, 75, 100);
  const selected = { ...product, ...offer };
  const start = Date.parse('2026-12-03T22:00:00Z');
  const end = Date.parse('2026-12-04T22:00:00Z');
  assert.equal(offer.offerTitle, 'عرض التوفير');
  assert.equal(offer.offerApprovedAt, '2026-12-03T09:00:00Z');
  assert.equal(readProductOffer({ offer_title: 'عرض[[SNG_OFFER:invalid' }, 100, 100).offerStatus, 'pending_approval');
  assert.equal(readProductOffer({ offer_title: 'عرض[[SNG_OFFER:invalid' }, 100, 100).offerTitle, 'عرض');
  assert.equal(hasProductOffer(selected, start - 1), false);
  assert.equal(hasProductOffer(selected, start), true);
  assert.equal(hasProductOffer(selected, end), false);
  assert.equal(nextOfferBoundary([selected], start), end);
  assert.equal(hasProductOffer({ ...selected, offerStatus: 'rejected' }, start), false);
  assert.equal(hasProductOffer({ ...selected, inStock: false }, start), false);
});

test('global and store placement outrank unpinned offers, then discount and savings decide', () => {
  const global = { ...product, id: 'global', offerPlacement: 'global_top20', offerPriority: 1 } as Product;
  const store = { ...product, id: 'store', offerPlacement: 'store_top', offerPriority: 1 } as Product;
  const both = { ...product, id: 'both', offerPlacement: 'both_top', offerPriority: 2 } as Product;
  const largerSaving = { ...product, id: 'saving', price: 150, originalPrice: 200 };
  const candidates = [product, both, global, largerSaving, store];
  for (const [forStore, first, last] of [[false, global, store], [true, store, global]] as const) {
    const sorted = [...candidates].sort((a, b) => compareOfferPlacement(a, b, forStore) || compareOfferDiscount(a, b));
    assert.deepEqual(sorted.map(item => item.id), [first.id, 'both', 'saving', 'offer', last.id]);
  }
});
