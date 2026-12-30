import type { Order, Store } from "../types/index.ts";
import { calculateDistanceKm, formatEGP } from "./orderCalculations.ts";
import { cleanCourierName } from "./sanitizeName.ts";
import { cairoDay } from "./orderIntegration.ts";

export type FleetDatePeriod = "today" | "week" | "month" | "all";
export type FleetVehicleType = "motorcycle" | "bicycle" | "car";
export type FleetScopeFilter = "all" | "freelance" | "dedicated" | "live";
export type FleetSortKey =
  | "earnings"
  | "deliveries"
  | "distance"
  | "speed"
  | "gmv"
  | "completion";

export interface FleetCourierInput {
  id: string;
  name: string;
  phone: string;
  storeId?: string;
  vehicleType?: string;
  courierStatus?: string;
  avatarUrl?: string;
}

export interface CourierStoreShare {
  storeId: string;
  storeName: string;
  count: number;
}

export interface CourierStats {
  id: string;
  name: string;
  phone: string;
  vehicleType: FleetVehicleType;
  deliveredCount: number;
  cancelledCount: number;
  completionRate: number | null;
  totalEarnings: number;
  totalDeliveryFees: number;
  totalTips: number;
  earningsPerTrip: number;
  totalDeliveredGMV: number;
  estimatedDistanceKm: number;
  distanceMeasuredCount: number;
  avgDistanceKm: number | null;
  ratePerKm: number | null;
  avgDeliveryMinutes: number | null;
  timedCount: number;
  dedicatedStoreId?: string;
  dedicatedStoreName?: string;
  isFreelance: boolean;
  topStores: CourierStoreShare[];
}

export interface FleetAllocationSummary {
  couriersCount: number;
  activeCount: number;
  deliveries: number;
  earnings: number;
  distanceKm: number;
}

export interface VehiclePerformanceRow {
  type: FleetVehicleType;
  label: string;
  registeredCount: number;
  sharePct: number;
  activeCount: number;
  deliveries: number;
  earnings: number;
  avgDeliveryMinutes: number | null;
}

export interface FleetTrendBucket {
  key: string;
  label: string;
  fullLabel: string;
  deliveries: number;
  earnings: number;
  gmv: number;
  cancelled: number;
}

export interface FleetTotals {
  totalRegistered: number;
  activeWorkingCouriers: number;
  freelanceCount: number;
  dedicatedCount: number;
  totalDeliveries: number;
  totalCancelledWithCourier: number;
  completionRate: number | null;
  avgDeliveryMinutes: number | null;
  totalTimedOrders: number;
  totalDistance: number;
  totalDistanceMeasuredOrders: number;
  avgDistancePerTrip: number | null;
  totalDeliveryFees: number;
  totalTips: number;
  totalCourierEarnings: number;
  totalDeliveredGMV: number;
  avgDeliveryFee: number;
  minDeliveryFee: number;
  maxDeliveryFee: number;
  earningsPerOrder: number;
  ratePerKm: number;
  freelanceSummary: FleetAllocationSummary;
  dedicatedSummary: FleetAllocationSummary;
}

export interface FleetIntelligenceResult {
  courierMetrics: CourierStats[];
  fleetTotals: FleetTotals;
  vehiclePerformance: VehiclePerformanceRow[];
  trend: FleetTrendBucket[];
  trendMode: "hours" | "days" | "months";
}

const intFormatter = new Intl.NumberFormat("en-US", {
  maximumFractionDigits: 0,
});

const dayMs = 86_400_000;

export function fmtFleetInt(value: number): string {
  return intFormatter.format(Math.round(Number.isFinite(value) ? value : 0));
}

export function fmtFleetDecimal(value: number, maxFractionDigits = 1): string {
  return new Intl.NumberFormat("en-US", {
    maximumFractionDigits: maxFractionDigits,
  }).format(Number.isFinite(value) ? value : 0);
}

export function fmtFleetEgp(value: number): string {
  return formatEGP(Number.isFinite(value) ? value : 0);
}

export function fmtFleetPct(value: number | null): string {
  if (value === null || !Number.isFinite(value)) return "—";
  return `${fmtFleetDecimal(value, 1)}%`;
}

export function fmtCairoDateLabel(now: Date = new Date()): string {
  return new Intl.DateTimeFormat("ar-EG-u-nu-latn", {
    timeZone: "Africa/Cairo",
    day: "numeric",
    month: "long",
    year: "numeric",
  }).format(now);
}

export function normalizeVehicleType(raw?: string): FleetVehicleType {
  const v = String(raw || "motorcycle").toLowerCase().trim();
  if (v === "car" || v.includes("سيار")) return "car";
  if (v === "bicycle" || v.includes("عجل") || v.includes("دراج")) return "bicycle";
  return "motorcycle";
}

export function vehicleLabel(type: FleetVehicleType): string {
  switch (type) {
    case "car":
      return "سيارة";
    case "bicycle":
      return "دراجة هوائية";
    default:
      return "موتوسيكل";
  }
}

function orderTimestamp(order: Order): number {
  const raw = order.deliveredAt || order.createdAt || "";
  const ts = new Date(raw).getTime();
  return Number.isFinite(ts) ? ts : NaN;
}

function orderDeliveryMinutes(order: Order): number | null {
  if (!order.deliveredAt || !order.createdAt) return null;
  const start = new Date(order.createdAt).getTime();
  const end = new Date(order.deliveredAt).getTime();
  if (!Number.isFinite(start) || !Number.isFinite(end)) return null;
  const diffMs = end - start;
  if (diffMs <= 0) return null;
  return Math.max(2, Math.min(180, Math.round(diffMs / 60_000)));
}

function orderPrimaryStoreId(order: Order): string | undefined {
  return order.storeIds?.[0] || order.storeId || order.items?.[0]?.product?.storeId || undefined;
}

function cairoHour(iso: string): number | null {
  const date = new Date(iso);
  if (!Number.isFinite(date.getTime())) return null;
  const part = new Intl.DateTimeFormat("en-US", {
    timeZone: "Africa/Cairo",
    hour: "2-digit",
    hour12: false,
  })
    .formatToParts(date)
    .find((p) => p.type === "hour")?.value;
  if (!part) return null;
  const hour = Number(part) % 24;
  return Number.isFinite(hour) ? hour : null;
}

function cairoMonthKey(isoOrDate: string | Date): string {
  const day = cairoDay(isoOrDate);
  return day ? day.slice(0, 7) : "";
}

function shiftCairoDay(dayStr: string, offsetDays: number): string {
  const ts = Date.parse(`${dayStr}T12:00:00Z`);
  if (!Number.isFinite(ts)) return dayStr;
  return cairoDay(new Date(ts + offsetDays * dayMs));
}

function formatDayShort(dayStr: string): string {
  const [, month, day] = dayStr.split("-");
  if (!month || !day) return dayStr;
  return `${Number(day)}/${Number(month)}`;
}

function formatMonthShort(monthKey: string): string {
  const [year, month] = monthKey.split("-");
  if (!year || !month) return monthKey;
  return `${month}/${year.slice(2)}`;
}

export function filterOrdersByPeriod(
  orders: Order[],
  period: FleetDatePeriod,
  now: Date = new Date()
): Order[] {
  if (period === "all") return orders;
  const todayStr = cairoDay(now);
  const nowMs = now.getTime();
  const cutoffMs =
    period === "week" ? nowMs - 7 * dayMs : period === "month" ? nowMs - 30 * dayMs : 0;

  return orders.filter((order) => {
    if (period === "today") {
      const day = cairoDay(order.deliveredAt || order.createdAt || "");
      return Boolean(day) && day === todayStr;
    }
    const ts = orderTimestamp(order);
    return Number.isFinite(ts) && ts >= cutoffMs;
  });
}

function buildTrendBuckets(
  deliveredOrders: Order[],
  cancelledOrders: Order[],
  period: FleetDatePeriod,
  now: Date
): { trend: FleetTrendBucket[]; trendMode: "hours" | "days" | "months" } {
  const todayStr = cairoDay(now);

  let mode: "hours" | "days" | "months" =
    period === "today" ? "hours" : period === "all" ? "months" : "days";

  if (period === "all") {
    const timestamps = [...deliveredOrders, ...cancelledOrders]
      .map(orderTimestamp)
      .filter(Number.isFinite);
    if (timestamps.length > 0) {
      const minTs = Math.min(...timestamps);
      const maxTs = Math.max(...timestamps);
      if (maxTs - minTs <= 30 * dayMs) {
        mode = "days";
      }
    }
  }

  const buckets: FleetTrendBucket[] = [];
  const bucketMap = new Map<string, FleetTrendBucket>();

  if (mode === "hours") {
    for (let h = 0; h < 24; h += 2) {
      const start = String(h).padStart(2, "0");
      const end = String(h + 2).padStart(2, "0");
      const bucket: FleetTrendBucket = {
        key: `${start}-${end}`,
        label: start,
        fullLabel: `${start}:00 - ${end}:00`,
        deliveries: 0,
        earnings: 0,
        gmv: 0,
        cancelled: 0,
      };
      buckets.push(bucket);
      bucketMap.set(bucket.key, bucket);
    }
  } else if (mode === "days") {
    const span = period === "week" ? 7 : 30;
    for (let i = span - 1; i >= 0; i -= 1) {
      const key = shiftCairoDay(todayStr, -i);
      const short = formatDayShort(key);
      const bucket: FleetTrendBucket = {
        key,
        label: short,
        fullLabel: key,
        deliveries: 0,
        earnings: 0,
        gmv: 0,
        cancelled: 0,
      };
      buckets.push(bucket);
      bucketMap.set(key, bucket);
    }
  } else {
    const [yearRaw, monthRaw] = todayStr.split("-").map(Number);
    for (let i = 11; i >= 0; i -= 1) {
      const d = new Date(Date.UTC(yearRaw, monthRaw - 1 - i, 15));
      const key = `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
      const bucket: FleetTrendBucket = {
        key,
        label: formatMonthShort(key),
        fullLabel: key,
        deliveries: 0,
        earnings: 0,
        gmv: 0,
        cancelled: 0,
      };
      buckets.push(bucket);
      bucketMap.set(key, bucket);
    }
  }

  const keyFor = (iso: string): string => {
    if (!iso) return "";
    if (mode === "hours") {
      const h = cairoHour(iso);
      if (h === null) return "";
      const slot = Math.floor(h / 2) * 2;
      return `${String(slot).padStart(2, "0")}-${String(slot + 2).padStart(2, "0")}`;
    }
    if (mode === "days") return cairoDay(iso);
    return cairoMonthKey(iso);
  };

  for (const order of deliveredOrders) {
    const key = keyFor(order.deliveredAt || order.createdAt || "");
    const bucket = bucketMap.get(key);
    if (!bucket) continue;
    bucket.deliveries += 1;
    bucket.earnings += (order.deliveryFee || 0) + (order.tip || 0);
    bucket.gmv += order.total || 0;
  }

  for (const order of cancelledOrders) {
    const key = keyFor(order.deliveredAt || order.createdAt || "");
    const bucket = bucketMap.get(key);
    if (!bucket) continue;
    bucket.cancelled += 1;
  }

  return { trend: buckets, trendMode: mode };
}

export function computeFleetIntelligence({
  orders,
  stores,
  couriers,
  period,
  now = new Date(),
}: {
  orders: Order[];
  stores: Store[];
  couriers: FleetCourierInput[];
  period: FleetDatePeriod;
  now?: Date;
}): FleetIntelligenceResult {
  const storeById = new Map(stores.map((s) => [s.id, s]));
  const periodOrders = filterOrdersByPeriod(orders, period, now);
  const deliveredOrders = periodOrders.filter((o) => o.orderStatus === "delivered");
  const cancelledWithCourierOrders = periodOrders.filter(
    (o) => o.orderStatus === "cancelled" && Boolean(o.courierId)
  );

  const courierMap = new Map<
    string,
    {
      name: string;
      phone: string;
      storeId?: string;
      vehicleType: FleetVehicleType;
      knownCourier: boolean;
      orders: Order[];
      cancelledCount: number;
    }
  >();

  for (const c of couriers) {
    courierMap.set(c.id, {
      name: cleanCourierName(c.name, c.phone),
      phone: c.phone || "",
      storeId: c.storeId || "",
      vehicleType: normalizeVehicleType(c.vehicleType),
      knownCourier: true,
      orders: [],
      cancelledCount: 0,
    });
  }

  for (const o of deliveredOrders) {
    const cId = o.courierId;
    if (!cId) continue;
    const existing = courierMap.get(cId);
    if (existing) {
      existing.orders.push(o);
    } else {
      courierMap.set(cId, {
        name: cleanCourierName(o.courierName, o.courierPhone),
        phone: o.courierPhone || "",
        storeId: "",
        vehicleType: "motorcycle",
        knownCourier: false,
        orders: [o],
        cancelledCount: 0,
      });
    }
  }

  for (const o of cancelledWithCourierOrders) {
    const cId = o.courierId;
    if (!cId) continue;
    const existing = courierMap.get(cId);
    if (existing) {
      existing.cancelledCount += 1;
    }
  }

  const courierMetrics: CourierStats[] = [];

  let fleetMinutesSum = 0;
  let fleetTimedOrders = 0;
  let fleetDistanceSum = 0;
  let fleetDistanceMeasuredOrders = 0;
  let fleetTipsSum = 0;
  let fleetDeliveryFeesSum = 0;
  let fleetEarningsSum = 0;
  let fleetGmvSum = 0;

  const vehicleAgg: Record<
    FleetVehicleType,
    {
      registeredCount: number;
      activeCount: number;
      deliveries: number;
      earnings: number;
      minutesSum: number;
      timedCount: number;
    }
  > = {
    motorcycle: {
      registeredCount: 0,
      activeCount: 0,
      deliveries: 0,
      earnings: 0,
      minutesSum: 0,
      timedCount: 0,
    },
    bicycle: {
      registeredCount: 0,
      activeCount: 0,
      deliveries: 0,
      earnings: 0,
      minutesSum: 0,
      timedCount: 0,
    },
    car: {
      registeredCount: 0,
      activeCount: 0,
      deliveries: 0,
      earnings: 0,
      minutesSum: 0,
      timedCount: 0,
    },
  };

  for (const c of couriers) {
    vehicleAgg[normalizeVehicleType(c.vehicleType)].registeredCount += 1;
  }

  const freelanceSummary: FleetAllocationSummary = {
    couriersCount: 0,
    activeCount: 0,
    deliveries: 0,
    earnings: 0,
    distanceKm: 0,
  };
  const dedicatedSummary: FleetAllocationSummary = {
    couriersCount: 0,
    activeCount: 0,
    deliveries: 0,
    earnings: 0,
    distanceKm: 0,
  };

  courierMap.forEach((data, id) => {
    const deliveredCount = data.orders.length;

    let totalDeliveryFees = 0;
    let totalTips = 0;
    let totalDeliveredGMV = 0;
    let totalDistanceKm = 0;
    let distanceMeasuredCount = 0;
    let totalMinutes = 0;
    let timedCount = 0;
    const storeCounts = new Map<string, number>();

    for (const o of data.orders) {
      const fee = o.deliveryFee || 0;
      const tip = o.tip || 0;
      totalDeliveryFees += fee;
      totalTips += tip;
      totalDeliveredGMV += o.total || 0;

      const sId = orderPrimaryStoreId(o);
      const store = sId ? storeById.get(sId) : undefined;
      if (
        store?.coordinates?.latitude != null &&
        store?.coordinates?.longitude != null &&
        o.coordinates?.latitude != null &&
        o.coordinates?.longitude != null
      ) {
        const dist = calculateDistanceKm(
          store.coordinates.latitude,
          store.coordinates.longitude,
          o.coordinates.latitude,
          o.coordinates.longitude
        );
        const estimated = Math.max(0.5, dist * 1.35);
        totalDistanceKm += estimated;
        distanceMeasuredCount += 1;
        fleetDistanceSum += estimated;
        fleetDistanceMeasuredOrders += 1;
      }

      const mins = orderDeliveryMinutes(o);
      if (mins !== null) {
        totalMinutes += mins;
        timedCount += 1;
        fleetMinutesSum += mins;
        fleetTimedOrders += 1;
        vehicleAgg[data.vehicleType].minutesSum += mins;
        vehicleAgg[data.vehicleType].timedCount += 1;
      }

      if (sId) {
        storeCounts.set(sId, (storeCounts.get(sId) || 0) + 1);
      }
    }

    const totalEarnings = totalDeliveryFees + totalTips;
    fleetDeliveryFeesSum += totalDeliveryFees;
    fleetTipsSum += totalTips;
    fleetEarningsSum += totalEarnings;
    fleetGmvSum += totalDeliveredGMV;

    // Real storeId assignment takes precedence; fallback only for legacy unknown couriers
    let dedicatedStoreId: string | undefined;
    let dedicatedStoreName: string | undefined;
    let isFreelance = true;

    if (data.knownCourier) {
      if (data.storeId) {
        dedicatedStoreId = data.storeId;
        dedicatedStoreName = storeById.get(data.storeId)?.name || "متجر مخصص";
        isFreelance = false;
      }
    } else if (deliveredCount >= 3) {
      storeCounts.forEach((count, stId) => {
        if (count / deliveredCount >= 0.7) {
          const st = storeById.get(stId);
          if (st) {
            dedicatedStoreId = st.id;
            dedicatedStoreName = st.name;
            isFreelance = false;
          }
        }
      });
    }

    const topStores: CourierStoreShare[] = Array.from(storeCounts.entries())
      .map(([storeId, count]) => ({
        storeId,
        storeName: storeById.get(storeId)?.name || "متجر",
        count,
      }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 3);

    const attempts = deliveredCount + data.cancelledCount;
    const completionRate =
      attempts > 0 ? Math.round((deliveredCount / attempts) * 100) : null;
    const roundedDistance = Number(totalDistanceKm.toFixed(1));

    const vAgg = vehicleAgg[data.vehicleType];
    if (deliveredCount > 0) vAgg.activeCount += 1;
    vAgg.deliveries += deliveredCount;
    vAgg.earnings += totalEarnings;

    const alloc = isFreelance ? freelanceSummary : dedicatedSummary;
    alloc.couriersCount += 1;
    if (deliveredCount > 0) alloc.activeCount += 1;
    alloc.deliveries += deliveredCount;
    alloc.earnings += totalEarnings;
    alloc.distanceKm += totalDistanceKm;

    courierMetrics.push({
      id,
      name: data.name,
      phone: data.phone,
      vehicleType: data.vehicleType,
      deliveredCount,
      cancelledCount: data.cancelledCount,
      completionRate,
      totalEarnings,
      totalDeliveryFees,
      totalTips,
      earningsPerTrip: deliveredCount > 0 ? totalEarnings / deliveredCount : 0,
      totalDeliveredGMV,
      estimatedDistanceKm: roundedDistance,
      distanceMeasuredCount,
      avgDistanceKm:
        distanceMeasuredCount > 0
          ? Number((totalDistanceKm / distanceMeasuredCount).toFixed(1))
          : null,
      ratePerKm:
        totalDistanceKm > 0
          ? Number((totalDeliveryFees / totalDistanceKm).toFixed(2))
          : null,
      avgDeliveryMinutes:
        timedCount > 0 ? Math.round(totalMinutes / timedCount) : null,
      timedCount,
      dedicatedStoreId,
      dedicatedStoreName,
      isFreelance,
      topStores,
    });
  });

  // Account for delivered orders without courierId in fleet-wide fee/time/distance totals
  for (const o of deliveredOrders) {
    if (o.courierId) continue;
    const fee = o.deliveryFee || 0;
    const tip = o.tip || 0;
    fleetDeliveryFeesSum += fee;
    fleetTipsSum += tip;
    fleetEarningsSum += fee + tip;
    fleetGmvSum += o.total || 0;

    const sId = orderPrimaryStoreId(o);
    const store = sId ? storeById.get(sId) : undefined;
    if (
      store?.coordinates?.latitude != null &&
      store?.coordinates?.longitude != null &&
      o.coordinates?.latitude != null &&
      o.coordinates?.longitude != null
    ) {
      const dist = calculateDistanceKm(
        store.coordinates.latitude,
        store.coordinates.longitude,
        o.coordinates.latitude,
        o.coordinates.longitude
      );
      fleetDistanceSum += Math.max(0.5, dist * 1.35);
      fleetDistanceMeasuredOrders += 1;
    }

    const mins = orderDeliveryMinutes(o);
    if (mins !== null) {
      fleetMinutesSum += mins;
      fleetTimedOrders += 1;
    }
  }

  freelanceSummary.distanceKm = Number(freelanceSummary.distanceKm.toFixed(1));
  dedicatedSummary.distanceKm = Number(dedicatedSummary.distanceKm.toFixed(1));

  const totalDeliveries = deliveredOrders.length;
  const totalCancelledWithCourier = cancelledWithCourierOrders.length;
  const totalAttempts = totalDeliveries + totalCancelledWithCourier;
  const completionRate =
    totalAttempts > 0
      ? Number(((totalDeliveries / totalAttempts) * 100).toFixed(1))
      : null;

  const positiveFees = deliveredOrders
    .map((o) => Number(o.deliveryFee || 0))
    .filter((fee) => Number.isFinite(fee) && fee > 0);
  const minDeliveryFee = positiveFees.length ? Math.min(...positiveFees) : 0;
  const maxDeliveryFee = positiveFees.length ? Math.max(...positiveFees) : 0;

  const registeredTotal = couriers.length;
  const vehiclePerformance: VehiclePerformanceRow[] = (
    ["motorcycle", "bicycle", "car"] as const
  ).map((type) => {
    const agg = vehicleAgg[type];
    return {
      type,
      label: vehicleLabel(type),
      registeredCount: agg.registeredCount,
      sharePct:
        registeredTotal > 0
          ? Math.round((agg.registeredCount / registeredTotal) * 100)
          : 0,
      activeCount: agg.activeCount,
      deliveries: agg.deliveries,
      earnings: agg.earnings,
      avgDeliveryMinutes:
        agg.timedCount > 0 ? Math.round(agg.minutesSum / agg.timedCount) : null,
    };
  });

  const { trend, trendMode } = buildTrendBuckets(
    deliveredOrders,
    cancelledWithCourierOrders,
    period,
    now
  );

  const totalDistanceRounded = Number(fleetDistanceSum.toFixed(1));
  const avgDistancePerTrip =
    fleetDistanceMeasuredOrders > 0
      ? Number((fleetDistanceSum / fleetDistanceMeasuredOrders).toFixed(1))
      : null;

  const fleetTotals: FleetTotals = {
    totalRegistered: couriers.length || courierMetrics.length,
    activeWorkingCouriers: courierMetrics.filter((c) => c.deliveredCount > 0).length,
    freelanceCount: freelanceSummary.couriersCount,
    dedicatedCount: dedicatedSummary.couriersCount,
    totalDeliveries,
    totalCancelledWithCourier,
    completionRate,
    avgDeliveryMinutes:
      fleetTimedOrders > 0 ? Math.round(fleetMinutesSum / fleetTimedOrders) : null,
    totalTimedOrders: fleetTimedOrders,
    totalDistance: totalDistanceRounded,
    totalDistanceMeasuredOrders: fleetDistanceMeasuredOrders,
    avgDistancePerTrip,
    totalDeliveryFees: fleetDeliveryFeesSum,
    totalTips: fleetTipsSum,
    totalCourierEarnings: fleetEarningsSum,
    totalDeliveredGMV: fleetGmvSum,
    avgDeliveryFee:
      totalDeliveries > 0
        ? Number((fleetDeliveryFeesSum / totalDeliveries).toFixed(1))
        : 0,
    minDeliveryFee,
    maxDeliveryFee,
    earningsPerOrder:
      totalDeliveries > 0
        ? Number((fleetEarningsSum / totalDeliveries).toFixed(1))
        : 0,
    ratePerKm:
      fleetDistanceSum > 0
        ? Number((fleetDeliveryFeesSum / fleetDistanceSum).toFixed(2))
        : 0,
    freelanceSummary,
    dedicatedSummary,
  };

  return {
    courierMetrics,
    fleetTotals,
    vehiclePerformance,
    trend,
    trendMode,
  };
}

export function filterAndSortCouriers(
  list: CourierStats[],
  options: {
    searchQuery: string;
    scope: FleetScopeFilter;
    includeInactive: boolean;
    sortBy: FleetSortKey;
    period: FleetDatePeriod;
    liveOnlineIds?: Set<string>;
  }
): CourierStats[] {
  const { searchQuery, scope, includeInactive, sortBy, period, liveOnlineIds } =
    options;
  const q = searchQuery.toLowerCase().trim();

  const filtered = list.filter((c) => {
    if (scope === "freelance" && !c.isFreelance) return false;
    if (scope === "dedicated" && c.isFreelance) return false;
    if (scope === "live" && !liveOnlineIds?.has(c.id)) return false;

    if (q) {
      return (
        c.name.toLowerCase().includes(q) ||
        c.phone.toLowerCase().includes(q) ||
        (c.dedicatedStoreName || "").toLowerCase().includes(q) ||
        vehicleLabel(c.vehicleType).toLowerCase().includes(q)
      );
    }

    if (!includeInactive && period !== "all" && scope !== "live") {
      return c.deliveredCount > 0 || c.cancelledCount > 0;
    }
    return true;
  });

  const sorted = [...filtered];
  sorted.sort((a, b) => {
    switch (sortBy) {
      case "speed": {
        const aNull = a.avgDeliveryMinutes === null;
        const bNull = b.avgDeliveryMinutes === null;
        if (aNull !== bNull) return aNull ? 1 : -1;
        if (a.avgDeliveryMinutes !== b.avgDeliveryMinutes) {
          return (a.avgDeliveryMinutes ?? 0) - (b.avgDeliveryMinutes ?? 0);
        }
        return b.deliveredCount - a.deliveredCount || b.totalEarnings - a.totalEarnings;
      }
      case "completion": {
        const aNull = a.completionRate === null;
        const bNull = b.completionRate === null;
        if (aNull !== bNull) return aNull ? 1 : -1;
        if (a.completionRate !== b.completionRate) {
          return (b.completionRate ?? 0) - (a.completionRate ?? 0);
        }
        return b.deliveredCount - a.deliveredCount || b.totalEarnings - a.totalEarnings;
      }
      case "deliveries":
        return b.deliveredCount - a.deliveredCount || b.totalEarnings - a.totalEarnings;
      case "distance":
        return (
          b.estimatedDistanceKm - a.estimatedDistanceKm ||
          b.deliveredCount - a.deliveredCount ||
          b.totalEarnings - a.totalEarnings
        );
      case "gmv":
        return (
          b.totalDeliveredGMV - a.totalDeliveredGMV ||
          b.deliveredCount - a.deliveredCount ||
          b.totalEarnings - a.totalEarnings
        );
      case "earnings":
      default:
        return (
          b.totalEarnings - a.totalEarnings ||
          b.deliveredCount - a.deliveredCount ||
          b.totalDeliveredGMV - a.totalDeliveredGMV
        );
    }
  });

  return sorted;
}

function escapeCsvCell(value: string | number | null | undefined): string {
  const str = value === null || value === undefined ? "" : String(value);
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function buildFleetCsv(couriers: CourierStats[]): string {
  const headers = [
    "الترتيب",
    "المندوب",
    "الهاتف",
    "المركبة",
    "التبعية",
    "الرحلات المسلمة",
    "الملغاة",
    "نسبة الإتمام %",
    "إجمالي الدخل",
    "الإكراميات",
    "المسافة كم",
    "متوسط الزمن دقيقة",
    "قيمة الفواتير",
  ];

  const rows = couriers.map((c, idx) => [
    idx + 1,
    c.name,
    c.phone,
    vehicleLabel(c.vehicleType),
    c.dedicatedStoreName ? `مخصص: ${c.dedicatedStoreName}` : "أسطول حر",
    c.deliveredCount,
    c.cancelledCount,
    c.completionRate !== null ? c.completionRate : "",
    Number(c.totalEarnings.toFixed(2)),
    Number(c.totalTips.toFixed(2)),
    Number(c.estimatedDistanceKm.toFixed(1)),
    c.avgDeliveryMinutes !== null ? c.avgDeliveryMinutes : "",
    Number(c.totalDeliveredGMV.toFixed(2)),
  ]);

  const lines = [
    headers.map(escapeCsvCell).join(","),
    ...rows.map((row) => row.map(escapeCsvCell).join(",")),
  ];
  return `\uFEFF${lines.join("\r\n")}`;
}
