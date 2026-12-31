import {
  DEFAULT_DELIVERY_PRICING,
  findMatchingServiceZone,
  haversineDistanceMeters,
  type ServiceZonesConfig,
} from './serviceZones.ts';

export interface FarePoint {
  latitude: number;
  longitude: number;
}

export interface ZoneDeliveryQuote {
  zoneId: string;
  zoneName: string;
  /** The zone's published range, for display. */
  min: number;
  max: number;
  /** Fee for the trip without extra stops. */
  baseFee: number;
  extraStops: number;
  extraStopFee: number;
  /** What the customer pays for delivery. */
  fee: number;
  /** Estimated road distance, or null when a pickup has no saved location. */
  routeMeters: number | null;
}

/** Straight-line distance understates streets; the same factor Volt uses for ETAs. */
const ROAD_FACTOR = 1.3;

const validPoint = (point: FarePoint | null | undefined): point is FarePoint =>
  !!point && Number.isFinite(point.latitude) && Number.isFinite(point.longitude) &&
  Math.abs(point.latitude) <= 90 && Math.abs(point.longitude) <= 180;

const meters = (a: FarePoint, b: FarePoint) =>
  haversineDistanceMeters(a.latitude, a.longitude, b.latitude, b.longitude);

/** Shortest path that visits every pickup and ends at the destination (at most a few stops). */
function shortestRouteMeters(pickups: FarePoint[], destination: FarePoint): number {
  if (pickups.length === 1) return meters(pickups[0], destination);
  let best = Infinity;
  const visit = (current: FarePoint, left: FarePoint[], total: number) => {
    if (total >= best) return;
    if (!left.length) {
      best = Math.min(best, total + meters(current, destination));
      return;
    }
    left.forEach((next, index) =>
      visit(next, left.filter((_, i) => i !== index), total + meters(current, next)));
  };
  pickups.forEach((start, index) => visit(start, pickups.filter((_, i) => i !== index), 0));
  return best;
}

/**
 * Prices delivery by the customer's zone: the zone minimum for short trips,
 * rising with road distance to the zone maximum, plus a share of the minimum
 * for every extra pickup. Returns null when the destination is outside every
 * priced zone, so callers keep their previous fee.
 *
 * A pickup without a saved location leaves the distance unknown; the fee is
 * then the middle of the range rather than either end.
 */
export function quoteZoneDelivery(
  config: ServiceZonesConfig | null | undefined,
  pickups: Array<FarePoint | null | undefined>,
  destination: FarePoint | null | undefined,
): ZoneDeliveryQuote | null {
  if (!config || !validPoint(destination) || pickups.length < 1 || pickups.length > 4) return null;
  const match = findMatchingServiceZone(destination.latitude, destination.longitude, config);
  const zone = match.matchedZone;
  const settings = config.pricing ?? DEFAULT_DELIVERY_PRICING;
  const pricePerKm = settings.pricePerKm ?? 0;
  const known = pickups.every(validPoint);
  const routeMeters = known ? shortestRouteMeters(pickups as FarePoint[], destination) * ROAD_FACTOR : null;
  const extraStops = pickups.length - 1;

  const range = zone?.deliveryFee;
  if (zone && range) {
    let baseFee: number;
    if (pricePerKm > 0 && range.max > range.min) {
      if (routeMeters === null) {
        baseFee = Math.ceil((range.min + range.max) / 2);
      } else {
        const extraKm = Math.max(0, (routeMeters - settings.nearMeters) / 1000);
        baseFee = Math.min(range.max, Math.ceil(range.min + extraKm * pricePerKm));
      }
    } else {
      const share = routeMeters === null
        ? 0.5
        : Math.min(1, Math.max(0, (routeMeters - settings.nearMeters) / (settings.farMeters - settings.nearMeters)));
      baseFee = Math.ceil(range.min + (range.max - range.min) * share);
    }
    const extraStopFee = Math.ceil(range.min * settings.extraStopRatio) * extraStops;
    return {
      zoneId: zone.id,
      zoneName: zone.name,
      min: range.min,
      max: range.max,
      baseFee,
      extraStops,
      extraStopFee,
      fee: baseFee + extraStopFee,
      routeMeters: routeMeters === null ? null : Math.round(routeMeters),
    };
  }

  if (!zone && config.strictMode === false && pricePerKm > 0 && match.nearestZone?.deliveryFee) {
    const nearest = match.nearestZone;
    const nearestFee = nearest.deliveryFee!;
    const effectiveMeters = routeMeters ?? settings.nearMeters;
    const extraKm = Math.max(0, (effectiveMeters - settings.nearMeters) / 1000);
    const baseFee = Math.ceil(nearestFee.min + extraKm * pricePerKm);
    const extraStopFee = Math.ceil(nearestFee.min * settings.extraStopRatio) * extraStops;
    return {
      zoneId: nearest.id,
      zoneName: nearest.name,
      min: nearestFee.min,
      max: baseFee,
      baseFee,
      extraStops,
      extraStopFee,
      fee: baseFee + extraStopFee,
      routeMeters: routeMeters === null ? null : Math.round(routeMeters),
    };
  }

  return null;
}

export type StoreDeliveryEstimate =
  | { kind: 'zone'; fee: number; zoneName: string }
  | { kind: 'needs-area' }
  | { kind: 'store'; fee: number };

/**
 * What a store card and the cart should show for delivery before checkout:
 * the zone price for the customer's address, a prompt to choose an address
 * when zones are priced and none is set, or the store's own fee otherwise.
 */
export function storeDeliveryEstimate(
  config: ServiceZonesConfig | null | undefined,
  store: { latitude?: number; longitude?: number; deliveryFee?: number },
  customer: Partial<FarePoint> | null | undefined,
): StoreDeliveryEstimate | null {
  const zonePricing = !!config?.zones.some((zone) => zone.active && zone.deliveryFee);
  if (zonePricing) {
    if (customer?.latitude == null || customer.longitude == null) return { kind: 'needs-area' };
    const pickup = store.latitude != null && store.longitude != null
      ? { latitude: store.latitude, longitude: store.longitude }
      : null;
    const quote = quoteZoneDelivery(config, [pickup], customer as FarePoint);
    if (quote) return { kind: 'zone', fee: quote.fee, zoneName: quote.zoneName };
  }
  return typeof store.deliveryFee === 'number' && Number.isFinite(store.deliveryFee)
    ? { kind: 'store', fee: store.deliveryFee }
    : null;
}
