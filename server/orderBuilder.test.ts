import { test } from "node:test";
import assert from "node:assert/strict";
import { buildOrder } from "./orderBuilder.ts";
import { checkoutQuoteHash } from "./checkoutQuote.ts";
import type { Product, Store, Coupon } from "../src/types/index.ts";
const product = {
  id: "p1",
  storeId: "s1",
  storeName: "متجر",
  name: "قهوة",
  description: "قهوة",
  price: 30,
  category: "مشروبات",
  imageType: "coffee",
  inStock: true,
  optionGroups: [
    {
      id: "size",
      title: "الحجم",
      required: true,
      options: [{ name: "كبير", price: 5 }],
    },
  ],
} as Product;
const store = {
  id: "s1",
  name: "متجر",
  status: "open",
  deliveryFee: 10,
  minOrder: 0,
} as Store;
const payload = () => ({
  id: "ord-00000000-0000-4000-8000-000000000000",
  items: [
    {
      product: { id: "p1", price: 0 },
      quantity: 2,
      selectedOptions: { الحجم: "كبير" },
      extraPrice: 0,
    },
  ],
  profileName: "أحمد",
  phone: "01012345678",
  ministry: "وزارة النقل",
  floorNumber: "5",
  roomNumber: "504",
  paymentMethod: "cash",
  tip: 5,
  total: 0,
});
const build = (input: any, p = product, s = store, c?: Coupon) =>
  buildOrder(input, "real-uid", new Map([[p.id, p]]), new Map([[s.id, s]]), c);
test("server ignores submitted prices, totals and identity", () => {
  const order = build({ ...payload(), profileId: "someone-else" });
  assert.equal(order.total, 89.9);
  assert.equal(order.serviceFee, 4.9);
  assert.equal(order.subtotal, 70);
  assert.equal(order.items[0].extraPrice, 5);
  assert.equal(order.profileId, "real-uid");
  assert.equal(order.paymentStatus, "cash_on_delivery");
});
test("server rejects forged options and missing required options", () => {
  for (const options of [
    { الحجم: "مزيف" },
    {},
    { الحجم: "كبير", unknown: "x" },
  ])
    assert.throws(() =>
      build({
        ...payload(),
        items: [{ ...payload().items[0], selectedOptions: options }],
      }),
    );
});
test("server rejects unavailable stock, closed stores and minimum order violations", () => {
  assert.throws(() => build(payload(), { ...product, inStock: false }));
  assert.throws(() => build(payload(), { ...product, inStock: true, archived: true }));
  assert.throws(() =>
    build(payload(), product, { ...store, status: "closed" }),
  );
  assert.throws(() => build(payload(), product, { ...store, minOrder: 200 }));
});
test("server rejects invalid quantities, tips, phone and coordinates", () => {
  for (const quantity of [0, -1, 1.5, 51])
    assert.throws(() =>
      build({ ...payload(), items: [{ ...payload().items[0], quantity }] }),
    );
  for (const tip of [-1, NaN, 1001])
    assert.throws(() => build({ ...payload(), tip }));
  assert.throws(() => build({ ...payload(), phone: "123" }));
  assert.throws(() =>
    build({ ...payload(), coordinates: { latitude: 91, longitude: 31 } }),
  );
});
test("server only accepts configured cash payment and valid coupons", () => {
  assert.throws(() => build({ ...payload(), paymentMethod: "unsupported" }));
  assert.throws(() => build({ ...payload(), couponCode: "FAKE" }));
  const order = build({ ...payload(), couponCode: "TEN" }, product, store, {
    code: "TEN",
    minOrder: 50,
    value: 10,
    discountType: "fixed",
  } as Coupon);
  assert.equal(order.total, 79.9);
});

test("cash payment is allowed for any valid order total", () => {
  assert.equal(build({ ...payload(), tip: 214.1 }).total, 299);
  assert.equal(build({ ...payload(), tip: 215.1 }).total, 300);
  assert.equal(build({ ...payload(), tip: 500 }).total, 584.9);
});

test('service fee uses the trusted subtotal, including options, with web limits', () => {
  for (const [price, serviceFee] of [[0, 4.9], [100, 8.4], [500, 16.5]]) {
    const order = build({...payload(), serviceFee: 0}, {...product, price});
    assert.equal(order.serviceFee, serviceFee);
    assert.equal(order.total, order.subtotal + 15 + serviceFee);
  }
  const free = build({...payload(), items: [{...payload().items[0], selectedOptions: {}}]}, {...product, price: 0, optionGroups: []});
  assert.equal(free.serviceFee, 0);
});

test('fee breakdown participates in quote confirmation even if total stays unchanged', () => {
  const order = build(payload());
  assert.notEqual(checkoutQuoteHash(order), checkoutQuoteHash({...order, serviceFee: 0}));
});

test('fractional discounts and tips are rounded before totaling the saved invoice', () => {
  const order = build({...payload(), couponCode: 'PERCENT', tip: .005}, product, store, {
    code: 'PERCENT', minOrder: 0, value: 33.33, discountType: 'percent',
  } as Coupon);
  assert.equal(order.discount, 23.33);
  assert.equal(order.tip, .01);
  assert.equal(order.total, 61.58);
});

test('service fee is charged once while included tax is not added again', () => {
  const input = {...payload(), tip: 0};
  const taxableStore = {...store, taxRate: 14, taxRegistrationNumber: '123456789'};
  const order = build(input, {...product, price: 52}, {...taxableStore, pricesIncludeTax: true});
  assert.equal(order.subtotal, 114);
  assert.equal(order.includedTax, 14);
  assert.equal(order.additionalTax, 0);
  assert.equal(order.total, 128.9);
  const exclusive = build(input, {...product, price: 45}, {...taxableStore, pricesIncludeTax: false});
  assert.equal(exclusive.additionalTax, 14);
  assert.equal(exclusive.total, 128.9);
});

test("electronic payment selection does not mark an order paid", () => {
  const order = build({ ...payload(), paymentMethod: "geidea" });
  assert.equal(order.paymentMethod, "geidea");
  assert.equal(order.paymentStatus, "pending");
});
test('real product IDs containing underscores take priority over legacy cart suffixes',()=>{
 const p={...product,id:'real_product'};
 const products=new Map([[p.id,p],['real',{...product,id:'real',price:999}]]);
 const input={...payload(),items:[{...payload().items[0],product:{id:p.id}}]};
 assert.equal(buildOrder(input,'real-uid',products,new Map([[store.id,store]])).items[0].product.id,p.id);
 assert.equal(buildOrder({...input,items:[{...input.items[0],product:{id:p.id+'_cart'}}]},'real-uid',new Map([[p.id,p]]),new Map([[store.id,store]])).items[0]?.product.id,p.id);
});

for (const method of ['wallet','card','vodafone_cash','instapay']) test('accepts payment method '+method,()=>{const o=build({...payload(),paymentMethod:method});assert.equal(o.paymentMethod,method);});

const zahra = { latitude: 30.1235, longitude: 31.732 };
const coverage = {
  strictMode: true,
  outsideMessage: "خارج النطاق",
  zones: [{
    id: "zahra-1", name: "زهرة العاصمة - المرحلة الأولى", city: "زهرة العاصمة", type: "circle" as const,
    center: [zahra.latitude, zahra.longitude] as [number, number], radiusMeters: 2200, active: true,
    deliveryFee: { min: 15, max: 20 },
  }],
};
const nearbyStore = { ...store, latitude: zahra.latitude + 0.0007, longitude: zahra.longitude } as Store;

test("delivery is priced by the customer's zone instead of the store fee", () => {
  const order = buildOrder({ ...payload(), coordinates: zahra }, "real-uid", new Map([[product.id, product]]), new Map([[store.id, nearbyStore]]), undefined, coverage);
  assert.equal(order.deliveryFee, 15);
  assert.equal(order.total, 70 + 15 + 4.9 + 5);
  assert.deepEqual(order.deliveryZone, { id: "zahra-1", name: "زهرة العاصمة - المرحلة الأولى", extraStops: 0, extraStopFee: 0 });
  assert.equal(order.storeSnapshots?.[0].deliveryFee, 15);
});

test("a second store is one trip with an extra stop, not a second delivery fee", () => {
  const secondProduct = { ...product, id: "p2", storeId: "s2", optionGroups: [] } as Product;
  const secondStore = { ...nearbyStore, id: "s2", name: "متجر تاني", deliveryFee: 10 } as Store;
  const input = { ...payload(), coordinates: zahra, items: [...payload().items, { product: { id: "p2" }, quantity: 1, selectedOptions: {}, extraPrice: 0 }] };
  const order = buildOrder(input, "real-uid", new Map([[product.id, product], [secondProduct.id, secondProduct]]),
    new Map([[store.id, nearbyStore], [secondStore.id, secondStore]]), undefined, coverage);
  assert.equal(order.deliveryFee, 15 + 6);
  assert.deepEqual(order.storeSnapshots?.map(snapshot => snapshot.deliveryFee), [21, 0]);
});

test("customers outside priced zones keep the store delivery fee", () => {
  const order = buildOrder({ ...payload(), coordinates: { latitude: 30.0444, longitude: 31.2357 } }, "real-uid",
    new Map([[product.id, product]]), new Map([[store.id, nearbyStore]]), undefined, coverage);
  assert.equal(order.deliveryFee, 10);
  assert.equal(order.deliveryZone, undefined);
  assert.equal(build(payload()).deliveryFee, 10);
});

test("buildOrder rejects missing coordinates when zone pricing is active", () => {
  assert.throws(
    () => buildOrder({ ...payload(), coordinates: undefined }, "real-uid",
      new Map([[product.id, product]]), new Map([[store.id, nearbyStore]]), undefined, coverage),
    /حدد موقع التوصيل على الخريطة/,
  );
});

test("multi-select option group sums multiple extras from string or array and enforces validation", () => {
  const koshary = {
    id: "p-koshary",
    storeId: "s1",
    storeName: "كشري ابو طارق",
    name: "كشري وسط",
    description: "كشري مصري",
    price: 40,
    category: "كشري",
    inStock: true,
    optionGroups: [
      {
        id: "size",
        title: "الحجم",
        required: true,
        multiple: false,
        options: [
          { name: "وسط", price: 0 },
          { name: "كبير", price: 15 },
        ],
      },
      {
        id: "extras",
        title: "إضافات الكشري",
        required: false,
        multiple: true,
        options: [
          { name: "عدس إضافي", price: 5 },
          { name: "حمص إضافي", price: 7 },
          { name: "تقلية إضافي", price: 4 },
        ],
      },
    ],
  } as Product;

  const base = payload();
  const fromString = buildOrder(
    {
      ...base,
      items: [
        {
          product: { id: "p-koshary" },
          quantity: 2,
          selectedOptions: {
            الحجم: "كبير",
            "إضافات الكشري": "عدس إضافي + حمص إضافي",
          },
        },
      ],
    },
    "user-1",
    new Map([["p-koshary", koshary]]),
    new Map([["s1", store]]),
  );
  assert.equal(fromString.items[0].extraPrice, 27);
  assert.equal(fromString.subtotal, (40 + 27) * 2);
  assert.equal(
    fromString.items[0].selectedOptions["إضافات الكشري"],
    "عدس إضافي + حمص إضافي",
  );

  const fromArray = buildOrder(
    {
      ...base,
      items: [
        {
          product: { id: "p-koshary" },
          quantity: 1,
          selectedOptions: {
            الحجم: "وسط",
            "إضافات الكشري": ["عدس إضافي", "تقلية إضافي"],
          },
        },
      ],
    },
    "user-1",
    new Map([["p-koshary", koshary]]),
    new Map([["s1", store]]),
  );
  assert.equal(fromArray.items[0].extraPrice, 9);
  assert.equal(
    fromArray.items[0].selectedOptions["إضافات الكشري"],
    "عدس إضافي + تقلية إضافي",
  );

  assert.throws(() =>
    buildOrder(
      {
        ...base,
        items: [
          {
            product: { id: "p-koshary" },
            quantity: 1,
            selectedOptions: {
              الحجم: "وسط",
              "إضافات الكشري": ["عدس إضافي", "جبنة وهمية"],
            },
          },
        ],
      },
      "user-1",
      new Map([["p-koshary", koshary]]),
      new Map([["s1", store]]),
    ),
  );

  assert.throws(() =>
    buildOrder(
      {
        ...base,
        items: [
          {
            product: { id: "p-koshary" },
            quantity: 1,
            selectedOptions: {
              الحجم: ["وسط", "كبير"],
            },
          },
        ],
      },
      "user-1",
      new Map([["p-koshary", koshary]]),
      new Map([["s1", store]]),
    ),
  );
});

test("variant pricing: override main option, delta add-ons, both separators", () => {
  const ful = {
    ...product,
    id: "ful",
    name: "ساندوتش فول",
    price: 12,
    optionGroups: [
      {
        id: "bread",
        title: "نوع الخبز",
        groupType: "bread",
        selectionType: "single",
        type: "radio",
        required: true,
        options: [
          { name: "بلدي", price: 0, priceValue: 12, pricingMode: "override" },
          { name: "شامي", price: 2, priceValue: 14, pricingMode: "override" },
          { name: "صغير", price: 0, priceValue: 10, pricingMode: "override" },
        ],
      },
      {
        id: "addons",
        title: "إضافات الفول والفلافل",
        selectionType: "multiple",
        isAddonGroup: true,
        required: false,
        options: [
          { name: "بيضة مسلوقة", price: 10, priceValue: 10, pricingMode: "delta" },
          { name: "طحينة إضافية", price: 5, priceValue: 5, pricingMode: "delta" },
          { name: "جبنة رومي", price: 10, isAvailable: false },
        ],
      },
    ],
  } as Product;
  const order = (selectedOptions: Record<string, unknown>) =>
    build(
      { ...payload(), items: [{ product: { id: "ful" }, quantity: 1, selectedOptions }] },
      ful,
    );

  const shamiEgg = order({ "نوع الخبز": "شامي", "إضافات الفول والفلافل": "بيضة مسلوقة" });
  assert.equal(shamiEgg.items[0].extraPrice, 12);
  assert.equal(shamiEgg.subtotal, 24);

  for (const addons of ["بيضة مسلوقة + طحينة إضافية", "بيضة مسلوقة، طحينة إضافية", ["بيضة مسلوقة", "طحينة إضافية"]]) {
    const o = order({ "نوع الخبز": "بلدي", "إضافات الفول والفلافل": addons });
    assert.equal(o.subtotal, 27);
    assert.equal(o.items[0].selectedOptions["إضافات الفول والفلافل"], "بيضة مسلوقة + طحينة إضافية");
  }

  // An override cheaper than the base price lowers the charged price too.
  assert.equal(order({ "نوع الخبز": "صغير" }).subtotal, 10);

  assert.throws(() => order({ "إضافات الفول والفلافل": "بيضة مسلوقة" }), /اختر نوع الخبز/);
  assert.throws(() => order({ "نوع الخبز": "شامي", "إضافات الفول والفلافل": "جبنة رومي" }), /غير متاح/);
  assert.throws(() => order({ "نوع الخبز": "شامي + بلدي" }), /غير/);
});

test("each store's snapshot carries its share of the coupon and service fee", () => {
  const p2 = { ...product, id: "p2", storeId: "s2", price: 90, optionGroups: [] } as Product;
  const s2 = { ...store, id: "s2", name: "متجر 2", deliveryFee: 15 } as Store;
  const coupon = { code: "OFF20", discountType: "fixed", value: 20, minOrder: 0 } as Coupon;
  const input = { ...payload(), couponCode: "OFF20", items: [...payload().items, { product: { id: "p2" }, quantity: 1, selectedOptions: {} }] };
  const order = buildOrder(input, "real-uid", new Map([[product.id, product], [p2.id, p2]]), new Map([[store.id, store], [s2.id, s2]]), coupon);
  const [a, b] = order.storeSnapshots!;
  // Items 70 + 90 = 160; service fee 4% = 6.4; coupon 20 split 70:90.
  assert.equal(order.serviceFee, 6.4);
  assert.equal(a.discount + b.discount, 20);
  assert.equal(a.discount, 8.75);
  assert.equal((a.serviceFee || 0) + (b.serviceFee || 0), 6.4);
  assert.equal(a.serviceFee, 2.8);
  assert.equal(a.total, 70 - 8.75 + 10 + 2.8);
  assert.equal(Math.round((a.total + b.total + order.tip) * 100) / 100, order.total);
});

test("the item keeps its price before an offer for the saved order", () => {
  const onOffer = { ...product, originalPrice: 40 } as Product;
  const order = build(payload(), onOffer);
  assert.equal(order.items[0].product.originalPrice, 40);
  assert.equal(order.items[0].product.price, 30);
});
