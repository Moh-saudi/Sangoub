import test from "node:test";
import assert from "node:assert/strict";
import type { Order, Store } from "../types/index.ts";
import {
  buildFleetCsv,
  computeFleetIntelligence,
  filterAndSortCouriers,
  fmtCairoDateLabel,
  fmtFleetDecimal,
  fmtFleetEgp,
  fmtFleetInt,
  fmtFleetPct,
  type FleetCourierInput,
} from "./fleetIntelligence.ts";

const NOW = new Date("2026-12-30T18:00:00Z");

const baseStore: Store = {
  id: "store-1",
  name: "مطعم الشبراوي",
  nameEn: "El Shabrawy",
  type: "مطعم",
  category: "restaurant",
  logo: "",
  banner: "",
  status: "open",
  rating: 4.5,
  ratingCount: 10,
  deliveryTime: "30 دقيقة",
  minOrder: 50,
  deliveryFee: 20,
  locationInDistrict: "الحي الحكومي",
  coordinates: { latitude: 30.0131, longitude: 31.733 },
};

function makeOrder(overrides: Partial<Order> & { id: string }): Order {
  return {
    orderNumber: overrides.id,
    profileId: "u-1",
    profileName: "عميل",
    phone: "01000000000",
    ministry: "",
    floorNumber: "",
    roomNumber: "",
    items: [],
    subtotal: 100,
    deliveryFee: 20,
    discount: 0,
    tip: 0,
    total: 120,
    paymentMethod: "cash",
    paymentStatus: "paid",
    orderStatus: "delivered",
    createdAt: "2026-12-30T12:00:00Z",
    deliveredAt: "2026-12-30T12:20:00Z",
    storeIds: ["store-1"],
    ...overrides,
  };
}

function makeCourier(overrides: Partial<FleetCourierInput> & { id: string; name: string }): FleetCourierInput {
  return {
    phone: "01012345678",
    vehicleType: "motorcycle",
    ...overrides,
  };
}

test("computes weighted average delivery minutes across all timed orders", () => {
  const couriers = [
    makeCourier({ id: "c1", name: "أحمد" }),
    makeCourier({ id: "c2", name: "محمود" }),
  ];

  // c1: 10 orders @ 20 min each = 200 min
  const orders: Order[] = Array.from({ length: 10 }, (_, idx) =>
    makeOrder({
      id: `o-a-${idx}`,
      courierId: "c1",
      createdAt: "2026-12-30T10:00:00Z",
      deliveredAt: "2026-12-30T10:20:00Z",
    })
  );

  // c2: 1 order @ 64 min
  orders.push(
    makeOrder({
      id: "o-b-1",
      courierId: "c2",
      createdAt: "2026-12-30T10:00:00Z",
      deliveredAt: "2026-12-30T11:04:00Z",
    })
  );

  const result = computeFleetIntelligence({
    orders,
    stores: [baseStore],
    couriers,
    period: "today",
    now: NOW,
  });

  // Weighted: (10 * 20 + 64) / 11 = 264 / 11 = 24 (NOT unweighted (20 + 64) / 2 = 42)
  assert.equal(result.fleetTotals.avgDeliveryMinutes, 24);
  assert.equal(result.fleetTotals.totalTimedOrders, 11);
});

test("avgDistancePerTrip ignores orders without coordinates", () => {
  const couriers = [makeCourier({ id: "c1", name: "أحمد" })];
  const orders = [
    makeOrder({
      id: "o-with-coords",
      courierId: "c1",
      coordinates: { latitude: 30.0231, longitude: 31.743 },
    }),
    makeOrder({
      id: "o-without-coords",
      courierId: "c1",
      coordinates: undefined,
    }),
  ];

  const result = computeFleetIntelligence({
    orders,
    stores: [baseStore],
    couriers,
    period: "today",
    now: NOW,
  });

  assert.equal(result.fleetTotals.totalDeliveries, 2);
  assert.equal(result.fleetTotals.totalDistanceMeasuredOrders, 1);
  assert.equal(
    result.fleetTotals.avgDistancePerTrip,
    result.fleetTotals.totalDistance
  );
  assert.ok((result.fleetTotals.avgDistancePerTrip ?? 0) > 0);
});

test("classifies dedicated couriers by storeId and falls back for unknown legacy couriers", () => {
  const couriers = [
    makeCourier({ id: "c-ded", name: "مخصص", storeId: "store-1" }),
    makeCourier({ id: "c-free", name: "حر", storeId: "" }),
  ];

  const orders = [
    makeOrder({ id: "o-1", courierId: "c-ded" }),
    makeOrder({ id: "o-2", courierId: "c-free" }),
    // Legacy unknown courier with 3 orders, all at store-1 (100% >= 70%)
    makeOrder({ id: "o-3", courierId: "c-legacy", courierName: "قديم" }),
    makeOrder({ id: "o-4", courierId: "c-legacy", courierName: "قديم" }),
    makeOrder({ id: "o-5", courierId: "c-legacy", courierName: "قديم" }),
  ];

  const result = computeFleetIntelligence({
    orders,
    stores: [baseStore],
    couriers,
    period: "month",
    now: NOW,
  });

  const byId = new Map(result.courierMetrics.map((c) => [c.id, c]));
  assert.equal(byId.get("c-ded")?.isFreelance, false);
  assert.equal(byId.get("c-ded")?.dedicatedStoreName, "مطعم الشبراوي");
  assert.equal(byId.get("c-free")?.isFreelance, true);
  assert.equal(byId.get("c-legacy")?.isFreelance, false);
  assert.equal(byId.get("c-legacy")?.dedicatedStoreId, "store-1");
  assert.equal(result.fleetTotals.dedicatedCount, 2);
  assert.equal(result.fleetTotals.freelanceCount, 1);
});

test("calculates completion rate and cancelled count", () => {
  const couriers = [makeCourier({ id: "c1", name: "كريم" })];
  const orders = [
    makeOrder({ id: "o-1", courierId: "c1", orderStatus: "delivered" }),
    makeOrder({ id: "o-2", courierId: "c1", orderStatus: "delivered" }),
    makeOrder({ id: "o-3", courierId: "c1", orderStatus: "delivered" }),
    makeOrder({ id: "o-4", courierId: "c1", orderStatus: "cancelled" }),
  ];

  const result = computeFleetIntelligence({
    orders,
    stores: [baseStore],
    couriers,
    period: "week",
    now: NOW,
  });

  assert.equal(result.courierMetrics[0].deliveredCount, 3);
  assert.equal(result.courierMetrics[0].cancelledCount, 1);
  assert.equal(result.courierMetrics[0].completionRate, 75);
  assert.equal(result.fleetTotals.totalCancelledWithCourier, 1);
  assert.equal(result.fleetTotals.completionRate, 75);
});

test("filterAndSortCouriers handles speed/completion nulls last, scope, and includeInactive", () => {
  const couriers = [
    makeCourier({ id: "c-fast", name: "سريع", storeId: "" }),
    makeCourier({ id: "c-slow", name: "بطيء", storeId: "store-1" }),
    makeCourier({ id: "c-null", name: "بدون زمن", storeId: "" }),
    makeCourier({ id: "c-idle", name: "خامل", storeId: "" }),
  ];

  const orders = [
    makeOrder({
      id: "o-fast",
      courierId: "c-fast",
      createdAt: "2026-12-30T10:00:00Z",
      deliveredAt: "2026-12-30T10:15:00Z",
      deliveryFee: 15,
    }),
    makeOrder({
      id: "o-slow-1",
      courierId: "c-slow",
      createdAt: "2026-12-30T10:00:00Z",
      deliveredAt: "2026-12-30T10:45:00Z",
      deliveryFee: 30,
    }),
    makeOrder({
      id: "o-slow-2",
      courierId: "c-slow",
      orderStatus: "cancelled",
    }),
    makeOrder({
      id: "o-null",
      courierId: "c-null",
      createdAt: "2026-12-30T10:00:00Z",
      deliveredAt: "",
      deliveryFee: 25,
    }),
  ];

  const { courierMetrics } = computeFleetIntelligence({
    orders,
    stores: [baseStore],
    couriers,
    period: "month",
    now: NOW,
  });

  const bySpeed = filterAndSortCouriers(courierMetrics, {
    searchQuery: "",
    scope: "all",
    includeInactive: false,
    sortBy: "speed",
    period: "month",
  });
  assert.deepEqual(
    bySpeed.map((c) => c.id),
    ["c-fast", "c-slow", "c-null"]
  );

  const byCompletionWithIdle = filterAndSortCouriers(courierMetrics, {
    searchQuery: "",
    scope: "all",
    includeInactive: true,
    sortBy: "completion",
    period: "month",
  });
  // Both c-null and c-fast have 100% completion and 1 delivered order; tie-break by earnings desc (25 vs 15).
  assert.deepEqual(
    byCompletionWithIdle.map((c) => c.id),
    ["c-null", "c-fast", "c-slow", "c-idle"]
  );

  const liveOnly = filterAndSortCouriers(courierMetrics, {
    searchQuery: "",
    scope: "live",
    includeInactive: false,
    sortBy: "deliveries",
    period: "month",
    liveOnlineIds: new Set(["c-idle", "c-slow"]),
  });
  assert.deepEqual(
    liveOnly.map((c) => c.id),
    ["c-slow", "c-idle"]
  );

  const dedicatedOnly = filterAndSortCouriers(courierMetrics, {
    searchQuery: "",
    scope: "dedicated",
    includeInactive: true,
    sortBy: "earnings",
    period: "month",
  });
  assert.deepEqual(
    dedicatedOnly.map((c) => c.id),
    ["c-slow"]
  );
});

test("buildFleetCsv includes UTF-8 BOM, RFC 4180 escaping, and Latin digits only", () => {
  const csv = buildFleetCsv([
    {
      id: "c1",
      name: 'أحمد, "السريع"',
      phone: "01099887766",
      vehicleType: "car",
      deliveredCount: 12,
      cancelledCount: 1,
      completionRate: 92,
      totalEarnings: 345.5,
      totalDeliveryFees: 300,
      totalTips: 45.5,
      earningsPerTrip: 28.79,
      totalDeliveredGMV: 1850,
      estimatedDistanceKm: 42.3,
      distanceMeasuredCount: 10,
      avgDistanceKm: 4.2,
      ratePerKm: 7.09,
      avgDeliveryMinutes: 27,
      timedCount: 12,
      dedicatedStoreName: "متجر, اختبار",
      isFreelance: false,
      topStores: [],
    },
  ]);

  assert.equal(csv.startsWith("\uFEFF"), true);
  assert.equal(csv.includes('"أحمد, ""السريع"""'), true);
  assert.equal(csv.includes('"مخصص: متجر, اختبار"'), true);
  assert.equal(/[٠-٩]/.test(csv), false);
});

test("formatting helpers produce strictly Latin digits", () => {
  const samples = [
    fmtFleetInt(12345),
    fmtFleetDecimal(42.78, 1),
    fmtFleetEgp(987.5),
    fmtFleetPct(96.4),
    fmtCairoDateLabel(NOW),
  ];
  for (const s of samples) {
    assert.equal(/[٠-٩]/.test(s), false, `Found Arabic-Indic digit in: ${s}`);
  }
});
