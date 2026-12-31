// Pure helpers for grouping, filtering, and clustering couriers on the admin live map.

export type CourierFleetStatus =
  | 'in_trip'
  | 'moving'
  | 'stopped'
  | 'gps_off'
  | 'lost'
  | 'off'
  | 'offline';

export type CourierScopeFilter = 'all' | 'fleet' | 'store';

export type RosterSectionKey = 'active' | 'attention' | 'inactive';

export type RosterSection<T> = {
  key: RosterSectionKey;
  label: string;
  color: string;
  defaultOpen: boolean;
  items: T[];
};

export type ClusterablePoint<T> = {
  id: string;
  lat: number;
  lng: number;
  item: T;
};

export type MapCluster<T> = {
  id: string;
  lat: number;
  lng: number;
  items: T[];
};

export function shouldPlotCourierOnMap(params: {
  status: string;
  showOfflineOnMap: boolean;
  activeFilter: string;
  isSelected: boolean;
}): boolean {
  const isInactive = params.status === 'offline' || params.status === 'off';
  if (!isInactive) return true;
  return (
    params.showOfflineOnMap ||
    params.isSelected ||
    params.activeFilter === 'offline' ||
    params.activeFilter === 'off'
  );
}

export function matchesCourierScope(
  storeId: string | null | undefined,
  scope: CourierScopeFilter
): boolean {
  if (scope === 'all') return true;
  const hasStore = Boolean(String(storeId || '').trim());
  return scope === 'store' ? hasStore : !hasStore;
}

export function groupCouriersForRoster<T>(
  couriers: T[],
  statusOf: (courier: T) => CourierFleetStatus
): RosterSection<T>[] {
  const active: T[] = [];
  const attention: T[] = [];
  const inactive: T[] = [];

  for (const courier of couriers) {
    const status = statusOf(courier);
    if (status === 'in_trip' || status === 'moving' || status === 'stopped') {
      active.push(courier);
    } else if (status === 'gps_off' || status === 'lost') {
      attention.push(courier);
    } else {
      inactive.push(courier);
    }
  }

  return [
    {
      key: 'active',
      label: 'النشطون الآن',
      color: '#08766b',
      defaultOpen: true,
      items: active,
    },
    {
      key: 'attention',
      label: 'يحتاج متابعة',
      color: '#DC2626',
      defaultOpen: true,
      items: attention,
    },
    {
      key: 'inactive',
      label: 'غير متصل / مقفول',
      color: '#64748B',
      defaultOpen: false,
      items: inactive,
    },
  ];
}

const COINCIDENT_THRESHOLD_DEG = 0.00003;
const SPREAD_RADIUS_DEG = 0.00018;

function spreadCoincidentPoints<T>(points: ClusterablePoint<T>[]): MapCluster<T>[] {
  const groups: ClusterablePoint<T>[][] = [];

  for (const p of points) {
    const target = groups.find(
      (g) =>
        Math.abs(g[0].lat - p.lat) <= COINCIDENT_THRESHOLD_DEG &&
        Math.abs(g[0].lng - p.lng) <= COINCIDENT_THRESHOLD_DEG
    );
    if (target) {
      target.push(p);
    } else {
      groups.push([p]);
    }
  }

  const out: MapCluster<T>[] = [];
  for (const g of groups) {
    if (g.length === 1) {
      out.push({ id: g[0].id, lat: g[0].lat, lng: g[0].lng, items: [g[0].item] });
      continue;
    }
    const centerLat = g.reduce((sum, p) => sum + p.lat, 0) / g.length;
    const centerLng = g.reduce((sum, p) => sum + p.lng, 0) / g.length;
    g.forEach((p, idx) => {
      const angle = (2 * Math.PI * idx) / g.length;
      out.push({
        id: p.id,
        lat: centerLat + SPREAD_RADIUS_DEG * Math.sin(angle),
        lng: centerLng + SPREAD_RADIUS_DEG * Math.cos(angle),
        items: [p.item],
      });
    });
  }
  return out;
}

export function clusterMapMarkers<T>(
  points: ClusterablePoint<T>[],
  project: (lat: number, lng: number) => { x: number; y: number },
  options?: { radiusPx?: number; maxClusterZoom?: number; zoom?: number }
): MapCluster<T>[] {
  const radiusPx = options?.radiusPx ?? 44;
  const maxClusterZoom = options?.maxClusterZoom ?? 16;
  const zoom = options?.zoom ?? 13;

  if (points.length === 0) return [];
  if (zoom >= maxClusterZoom || radiusPx <= 0) {
    return spreadCoincidentPoints(points);
  }

  type Bucket = {
    members: ClusterablePoint<T>[];
    lat: number;
    lng: number;
    px: { x: number; y: number };
  };

  const buckets: Bucket[] = [];

  for (const p of points) {
    const pt = project(p.lat, p.lng);
    let nearest: Bucket | null = null;
    let nearestDist = Infinity;

    for (const b of buckets) {
      const d = Math.hypot(pt.x - b.px.x, pt.y - b.px.y);
      if (d <= radiusPx && d < nearestDist) {
        nearest = b;
        nearestDist = d;
      }
    }

    if (nearest) {
      nearest.members.push(p);
      const count = nearest.members.length;
      nearest.lat = nearest.members.reduce((sum, m) => sum + m.lat, 0) / count;
      nearest.lng = nearest.members.reduce((sum, m) => sum + m.lng, 0) / count;
      nearest.px = project(nearest.lat, nearest.lng);
    } else {
      buckets.push({
        members: [p],
        lat: p.lat,
        lng: p.lng,
        px: pt,
      });
    }
  }

  return buckets.map((b) => {
    if (b.members.length === 1) {
      const only = b.members[0];
      return { id: only.id, lat: only.lat, lng: only.lng, items: [only.item] };
    }
    const sortedIds = b.members.map((m) => m.id).sort();
    return {
      id: `cluster-${sortedIds.join(',')}`,
      lat: b.lat,
      lng: b.lng,
      items: b.members.map((m) => m.item),
    };
  });
}
