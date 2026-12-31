export type ZoneShapeType = 'circle' | 'polygon';

export interface ServiceZone {
  id: string;
  name: string;
  city: string;
  type: ZoneShapeType;
  center: [number, number]; // [lat, lng]
  radiusMeters: number;
  polygon?: [number, number][]; // Optional exact [lat, lng][] vertices
  active: boolean;
  color?: string;
  /** Delivery fee range in EGP for customers inside this zone. */
  deliveryFee?: ZoneDeliveryFee;
}

export interface ZoneDeliveryFee {
  min: number;
  max: number;
}

/** How a zone's fee range turns into one price. */
export interface DeliveryPricingSettings {
  /** Road distance at or below which the zone's minimum applies. */
  nearMeters: number;
  /** Road distance at or above which the zone's maximum applies. */
  farMeters: number;
  /** Each extra pickup stop adds this share of the zone minimum. */
  extraStopRatio: number;
  /** Extra EGP per road km beyond nearMeters (0 = legacy interpolation). */
  pricePerKm?: number;
  /** Sangoub's share of the delivery fee from independent couriers, in percent (0-50). */
  courierCommissionPercent?: number;
  /** Cash an independent courier may hold for Sangoub before new requests stop (EGP, 0 = no limit). */
  courierCashLimit?: number;
}

export const DEFAULT_DELIVERY_PRICING: DeliveryPricingSettings = {
  nearMeters: 1500,
  farMeters: 10000,
  extraStopRatio: 0.4,
};

export interface ServiceZonesConfig {
  strictMode: boolean;
  outsideMessage: string;
  zones: ServiceZone[];
  pricing?: DeliveryPricingSettings;
}

/** Returns a valid fee range, or undefined when the value is missing or malformed. */
export function readZoneDeliveryFee(value: unknown): ZoneDeliveryFee | undefined {
  if (!value || typeof value !== 'object') return undefined;
  const min = Number((value as any).min);
  const max = Number((value as any).max);
  if (!Number.isFinite(min) || !Number.isFinite(max) || min < 0 || max < min || max > 1000) return undefined;
  return { min, max };
}

export function readDeliveryPricingSettings(value: unknown): DeliveryPricingSettings | undefined {
  if (!value || typeof value !== 'object') return undefined;
  const nearMeters = Number((value as any).nearMeters);
  const farMeters = Number((value as any).farMeters);
  const extraStopRatio = Number((value as any).extraStopRatio);
  if (!Number.isFinite(nearMeters) || !Number.isFinite(farMeters) || !Number.isFinite(extraStopRatio) ||
    nearMeters < 0 || farMeters <= nearMeters || farMeters > 200000 || extraStopRatio < 0 || extraStopRatio > 2) {
    return undefined;
  }
  const settings: DeliveryPricingSettings = { nearMeters, farMeters, extraStopRatio };
  const pricePerKm = (value as any).pricePerKm;
  if (pricePerKm !== undefined) {
    if (typeof pricePerKm !== 'number' || !Number.isFinite(pricePerKm) || pricePerKm < 0 || pricePerKm > 200) return undefined;
    settings.pricePerKm = pricePerKm;
  }
  const commission = (value as any).courierCommissionPercent;
  if (commission !== undefined) {
    if (typeof commission !== 'number' || !Number.isFinite(commission) || commission < 0 || commission > 50) return undefined;
    settings.courierCommissionPercent = commission;
  }
  const cashLimit = (value as any).courierCashLimit;
  if (cashLimit !== undefined) {
    if (typeof cashLimit !== 'number' || !Number.isFinite(cashLimit) || cashLimit < 0 || cashLimit > 100000) return undefined;
    settings.courierCashLimit = cashLimit;
  }
  return settings;
}

export const DEFAULT_OUTSIDE_MESSAGE = 'خارج النطاق';

export const DEFAULT_SERVICE_ZONES: ServiceZone[] = [
  {
    id: 'gov-district',
    name: 'الحي الحكومي (العاصمة الإدارية)',
    city: 'العاصمة الإدارية الجديدة',
    type: 'circle',
    center: [30.0175, 31.7375],
    radiusMeters: 2800,
    active: true,
    color: '#FF5900',
  },
  {
    id: 'r1-district',
    name: 'الحي السكني الأول (R1)',
    city: 'العاصمة الإدارية الجديدة',
    type: 'circle',
    center: [30.0305, 31.6820],
    radiusMeters: 2200,
    active: true,
    color: '#2563EB',
  },
  {
    id: 'r2-district',
    name: 'الحي السكني الثاني (R2)',
    city: 'العاصمة الإدارية الجديدة',
    type: 'circle',
    center: [30.0365, 31.7010],
    radiusMeters: 2200,
    active: true,
    color: '#2563EB',
  },
  {
    id: 'r3-district',
    name: 'الحي السكني الثالث (R3 - المقصد)',
    city: 'العاصمة الإدارية الجديدة',
    type: 'circle',
    center: [30.0250, 31.7160],
    radiusMeters: 2400,
    active: true,
    color: '#2563EB',
  },
  {
    id: 'r4-district',
    name: 'الحي السكني الرابع (R4)',
    city: 'العاصمة الإدارية الجديدة',
    type: 'circle',
    center: [30.0445, 31.7180],
    radiusMeters: 2000,
    active: true,
    color: '#2563EB',
  },
  {
    id: 'r5-district',
    name: 'الحي السكني الخامس (R5 - جاردن سيتي)',
    city: 'العاصمة الإدارية الجديدة',
    type: 'circle',
    center: [30.0055, 31.6950],
    radiusMeters: 2400,
    active: true,
    color: '#2563EB',
  },
  {
    id: 'r6-district',
    name: 'الحي السكني السادس (R6)',
    city: 'العاصمة الإدارية الجديدة',
    type: 'circle',
    center: [30.0020, 31.7180],
    radiusMeters: 2000,
    active: true,
    color: '#2563EB',
  },
  {
    id: 'r7-district',
    name: 'الحي السكني السابع (R7)',
    city: 'العاصمة الإدارية الجديدة',
    type: 'circle',
    center: [29.9920, 31.7450],
    radiusMeters: 2600,
    active: true,
    color: '#2563EB',
  },
  {
    id: 'r8-district',
    name: 'الحي السكني الثامن (R8)',
    city: 'العاصمة الإدارية الجديدة',
    type: 'circle',
    center: [29.9780, 31.7580],
    radiusMeters: 2600,
    active: true,
    color: '#2563EB',
  },
  {
    id: 'zahret-el-assema',
    name: 'زهرة العاصمة',
    city: 'زهرة العاصمة',
    type: 'circle',
    center: [30.1235, 31.7320],
    radiusMeters: 2200,
    active: true,
    color: '#10B981',
  },
  {
    id: 'badr-city',
    name: 'مدينة بدر',
    city: 'مدينة بدر',
    type: 'circle',
    center: [30.1360, 31.7150],
    radiusMeters: 4200,
    active: true,
    color: '#8B5CF6',
  },
  {
    id: 'capital-gardens',
    name: 'حدائق العاصمة',
    city: 'حدائق العاصمة',
    type: 'circle',
    center: [30.1180, 31.7750],
    radiusMeters: 3500,
    active: true,
    color: '#0D9488',
  },
];

export const DEFAULT_SERVICE_ZONES_CONFIG: ServiceZonesConfig = {
  strictMode: true,
  outsideMessage: DEFAULT_OUTSIDE_MESSAGE,
  zones: DEFAULT_SERVICE_ZONES,
};

export function readServiceZonesConfig(value: unknown): ServiceZonesConfig | null {
  if (!value || typeof value !== 'object') return null;
  const { strictMode, outsideMessage, zones, pricing } = value as Partial<ServiceZonesConfig>;
  if (typeof strictMode !== 'boolean' || typeof outsideMessage !== 'string' || !Array.isArray(zones)) return null;

  const isPoint = (point: unknown): point is [number, number] => Array.isArray(point) && point.length === 2 &&
    point.every(Number.isFinite) && Math.abs(point[0]) <= 90 && Math.abs(point[1]) <= 180;
  const ids = new Set<string>();
  const normalized: ServiceZone[] = [];
  for (const zone of zones) {
    if (!zone || typeof zone.id !== 'string' || !zone.id.trim() || ids.has(zone.id) ||
      typeof zone.name !== 'string' || !zone.name.trim() || typeof zone.city !== 'string' ||
      typeof zone.active !== 'boolean' || !isPoint(zone.center) || !Number.isFinite(zone.radiusMeters) ||
      zone.radiusMeters <= 0 || (zone.type !== 'circle' && zone.type !== 'polygon') ||
      (zone.deliveryFee !== undefined && !readZoneDeliveryFee(zone.deliveryFee)) ||
      (zone.type === 'polygon' && (!Array.isArray(zone.polygon) || zone.polygon.length < 3 || !zone.polygon.every(isPoint)))) {
      return null;
    }
    ids.add(zone.id);
    normalized.push({
      id: zone.id, name: zone.name.trim(), city: zone.city.trim(), active: zone.active,
      type: zone.type, center: zone.center, radiusMeters: zone.radiusMeters,
      ...(zone.type === 'polygon' ? { polygon: zone.polygon } : {}),
      color: typeof zone.color === 'string' && /^#[0-9a-f]{6}$/i.test(zone.color) ? zone.color : '#FF5900',
      ...(zone.deliveryFee ? { deliveryFee: readZoneDeliveryFee(zone.deliveryFee) } : {}),
    });
  }
  if (pricing !== undefined && !readDeliveryPricingSettings(pricing)) return null;
  return {
    strictMode, outsideMessage: outsideMessage.trim() || DEFAULT_OUTSIDE_MESSAGE, zones: normalized,
    ...(pricing ? { pricing: readDeliveryPricingSettings(pricing) } : {}),
  };
}

/** Haversine distance in meters between two WGS84 coordinates */
export function haversineDistanceMeters(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const R = 6371000;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
  return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

/** Ray-casting point-in-polygon check for [lat, lng][] vertices */
export function isPointInPolygon(lat: number, lng: number, polygon: [number, number][]): boolean {
  if (!Array.isArray(polygon) || polygon.length < 3) return false;
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const xi = polygon[i][0];
    const yi = polygon[i][1];
    const xj = polygon[j][0];
    const yj = polygon[j][1];
    const intersect = yi > lng !== yj > lng && lat < ((xj - xi) * (lng - yi)) / (yj - yi + 1e-12) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

/** Checks if a coordinate falls inside a single ServiceZone */
export function isPointInZone(lat: number, lng: number, zone: ServiceZone): boolean {
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return false;
  if (zone.type === 'polygon' && Array.isArray(zone.polygon) && zone.polygon.length >= 3) {
    return isPointInPolygon(lat, lng, zone.polygon);
  }
  const dist = haversineDistanceMeters(lat, lng, zone.center[0], zone.center[1]);
  return dist <= (zone.radiusMeters || 1500);
}

export interface ZoneMatchResult {
  allowed: boolean;
  matchedZone: ServiceZone | null;
  nearestZone: ServiceZone | null;
  distanceToNearestMeters: number;
}

/** Validates whether (lat, lng) is allowed under the current ServiceZonesConfig */
export function findMatchingServiceZone(
  lat: number,
  lng: number,
  config: ServiceZonesConfig = DEFAULT_SERVICE_ZONES_CONFIG
): ZoneMatchResult {
  const activeZones = (config.zones || []).filter((z) => z.active);
  if (activeZones.length === 0) {
    return {
      allowed: !config.strictMode,
      matchedZone: null,
      nearestZone: null,
      distanceToNearestMeters: Infinity,
    };
  }

  let nearestZone: ServiceZone | null = null;
  let minDistance = Infinity;

  for (const zone of activeZones) {
    const d = haversineDistanceMeters(lat, lng, zone.center[0], zone.center[1]);
    if (d < minDistance) {
      minDistance = d;
      nearestZone = zone;
    }
    if (isPointInZone(lat, lng, zone)) {
      return {
        allowed: true,
        matchedZone: zone,
        nearestZone: zone,
        distanceToNearestMeters: Math.round(d),
      };
    }
  }

  return {
    allowed: !config.strictMode,
    matchedZone: null,
    nearestZone,
    distanceToNearestMeters: Math.round(minDistance),
  };
}

/** Computes padded Leaflet maxBounds [[south, west], [north, east]] covering active zones */
export function computeZonesBoundingBox(
  zones: ServiceZone[]
): [[number, number], [number, number]] {
  const active = zones.filter((z) => z.active);
  const source = active.length > 0 ? active : DEFAULT_SERVICE_ZONES;

  let minLat = Infinity;
  let maxLat = -Infinity;
  let minLng = Infinity;
  let maxLng = -Infinity;

  for (const z of source) {
    const pts: [number, number][] =
      z.type === 'polygon' && Array.isArray(z.polygon) && z.polygon.length >= 3
        ? z.polygon
        : [z.center];
    const radiusDegLat = ((z.radiusMeters || 2000) / 111320) * 1.4;
    const radiusDegLng = ((z.radiusMeters || 2000) / 96000) * 1.4;

    for (const [lat, lng] of pts) {
      minLat = Math.min(minLat, lat - radiusDegLat);
      maxLat = Math.max(maxLat, lat + radiusDegLat);
      minLng = Math.min(minLng, lng - radiusDegLng);
      maxLng = Math.max(maxLng, lng + radiusDegLng);
    }
  }

  const padLat = 0.035;
  const padLng = 0.045;
  return [
    [minLat - padLat, minLng - padLng],
    [maxLat + padLat, maxLng + padLng],
  ];
}

/** Safely parses ServiceZonesConfig from app_content JSONB */
export function parseServiceZonesConfig(rawContent: any): ServiceZonesConfig {
  try {
    const parsed = typeof rawContent === 'string' ? JSON.parse(rawContent) : rawContent;
    const sz = parsed?.serviceZones;
    if (!sz || typeof sz !== 'object') return DEFAULT_SERVICE_ZONES_CONFIG;
    const zones: ServiceZone[] = Array.isArray(sz.zones) && sz.zones.length > 0
      ? sz.zones.filter(
          (z: any) =>
            z &&
            typeof z.id === 'string' &&
            typeof z.name === 'string' &&
            Array.isArray(z.center) &&
            z.center.length === 2 &&
            Number.isFinite(Number(z.center[0])) &&
            Number.isFinite(Number(z.center[1]))
        ).map((z: any) => ({
          id: String(z.id),
          name: String(z.name),
          city: String(z.city || ''),
          type: z.type === 'polygon' && Array.isArray(z.polygon) && z.polygon.length >= 3 ? 'polygon' : 'circle',
          center: [Number(z.center[0]), Number(z.center[1])] as [number, number],
          radiusMeters: Number.isFinite(Number(z.radiusMeters)) ? Math.max(200, Number(z.radiusMeters)) : 2000,
          polygon: Array.isArray(z.polygon) ? z.polygon : undefined,
          active: z.active !== false,
          color: typeof z.color === 'string' ? z.color : '#FF5900',
          ...(readZoneDeliveryFee(z.deliveryFee) ? { deliveryFee: readZoneDeliveryFee(z.deliveryFee) } : {}),
        }))
      : DEFAULT_SERVICE_ZONES;

    return {
      strictMode: sz.strictMode !== false,
      outsideMessage: typeof sz.outsideMessage === 'string' && sz.outsideMessage.trim()
        ? sz.outsideMessage.trim()
        : DEFAULT_OUTSIDE_MESSAGE,
      zones,
      ...(readDeliveryPricingSettings(sz.pricing) ? { pricing: readDeliveryPricingSettings(sz.pricing) } : {}),
    };
  } catch {
    return DEFAULT_SERVICE_ZONES_CONFIG;
  }
}
