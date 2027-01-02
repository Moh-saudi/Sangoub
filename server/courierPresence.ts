// Live courier presence for the admin fleet map: where each courier is,
// whether they are receiving orders, moving or standing, and whether the
// app is still reporting. One row per courier in public.courier_presence.

export type CourierLocationStatus = 'ok' | 'gps_off' | 'permission_denied' | 'unknown';

export type PresenceRow = {
  courier_id: string;
  receiving: boolean | null;
  receiving_changed_at: string | null;
  latitude: number | null;
  longitude: number | null;
  accuracy: number | null;
  speed: number | null;
  heading: number | null;
  location_at: string | null;
  anchor_latitude: number | null;
  anchor_longitude: number | null;
  last_moved_at: string | null;
  last_seen_at: string;
  app_version: string | null;
  location_status?: CourierLocationStatus | null;
};

export type PresencePoint = {
  latitude: number;
  longitude: number;
  accuracy?: number | null;
  speed?: number | null;
  heading?: number | null;
};

export type PresenceUpdate = {
  receiving?: boolean;
  point?: PresencePoint | null;
  appVersion?: string | null;
  locationStatus?: CourierLocationStatus | null;
};

export type PresenceState = 'moving' | 'stopped' | 'gps_off' | 'off' | 'lost' | 'offline';

const LOCATION_STATUS_VALUES = new Set<CourierLocationStatus>([
  'ok',
  'gps_off',
  'permission_denied',
  'unknown',
]);

/** Validates the phone location status reported by the courier app. */
export function readLocationStatus(value: unknown): CourierLocationStatus | null {
  if (typeof value !== 'string') return null;
  const normalized = value.trim().toLowerCase() as CourierLocationStatus;
  return LOCATION_STATUS_VALUES.has(normalized) ? normalized : null;
}

/** A courier is moving when they left a 40 m circle or report driving speed. */
const MOVE_METERS = 40;
const MOVING_SPEED = 2; // m/s, about 7 km/h
/** Within this time after the last move the courier still counts as moving. */
const MOVING_WINDOW_MS = 90_000;
/** Receiving couriers report every 30 s; others every 2 min while the app runs. */
const RECEIVING_SILENCE_MS = 3 * 60_000;
const IDLE_SILENCE_MS = 6 * 60_000;

export function distanceMeters(a: { latitude: number; longitude: number }, b: { latitude: number; longitude: number }) {
  const rad = Math.PI / 180;
  const dLat = (b.latitude - a.latitude) * rad;
  const dLng = (b.longitude - a.longitude) * rad;
  const h = Math.sin(dLat / 2) ** 2 +
    Math.cos(a.latitude * rad) * Math.cos(b.latitude * rad) * Math.sin(dLng / 2) ** 2;
  return 2 * 6371000 * Math.asin(Math.min(1, Math.sqrt(h)));
}

const finite = (value: unknown, min: number, max: number) =>
  typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max ? value : null;

/** Reads a point from a request, or null when it is missing or invalid. */
export function readPresencePoint(input: any): PresencePoint | null {
  const latitude = finite(input?.latitude, -90, 90);
  const longitude = finite(input?.longitude, -180, 180);
  if (latitude === null || longitude === null) return null;
  return {
    latitude,
    longitude,
    accuracy: finite(input?.accuracy, 0, 10000),
    speed: finite(input?.speed, 0, 100),
    heading: finite(input?.heading, 0, 360),
  };
}

/** The row to store after an update; pure so it can be tested. */
export function nextPresenceRow(courierId: string, prev: PresenceRow | null, update: PresenceUpdate, nowIso: string): PresenceRow {
  const row: PresenceRow = prev ? { ...prev } : {
    courier_id: courierId,
    receiving: null,
    receiving_changed_at: null,
    latitude: null,
    longitude: null,
    accuracy: null,
    speed: null,
    heading: null,
    location_at: null,
    anchor_latitude: null,
    anchor_longitude: null,
    last_moved_at: null,
    last_seen_at: nowIso,
    app_version: null,
    location_status: null,
  };
  row.last_seen_at = nowIso;
  if (update.appVersion) row.app_version = String(update.appVersion).slice(0, 32);
  if (update.locationStatus !== undefined) {
    row.location_status = update.locationStatus;
  } else if (update.point) {
    row.location_status = 'ok';
  }
  if (typeof update.receiving === 'boolean' && update.receiving !== row.receiving) {
    row.receiving = update.receiving;
    row.receiving_changed_at = nowIso;
  }
  const point = update.point;
  if (point) {
    row.latitude = point.latitude;
    row.longitude = point.longitude;
    row.accuracy = point.accuracy ?? null;
    row.speed = point.speed ?? null;
    row.heading = point.heading ?? null;
    row.location_at = nowIso;
    const anchor = row.anchor_latitude !== null && row.anchor_longitude !== null
      ? { latitude: row.anchor_latitude, longitude: row.anchor_longitude }
      : null;
    const radius = Math.max(MOVE_METERS, Math.min(point.accuracy ?? 0, 100));
    const moved = !anchor || distanceMeters(anchor, point) > radius || (point.speed ?? 0) >= MOVING_SPEED;
    if (moved) {
      row.anchor_latitude = point.latitude;
      row.anchor_longitude = point.longitude;
      row.last_moved_at = nowIso;
    }
  }
  return row;
}

/** What the fleet map shows for a courier. */
export function classifyPresence(
  row: PresenceRow | null | undefined,
  nowMs: number,
  options?: { isStoreCourierOnDuty?: boolean },
): {
  state: PresenceState;
  stoppedSince: string | null;
} {
  if (!row) return { state: 'offline', stoppedSince: null };
  const silentFor = nowMs - new Date(row.last_seen_at).getTime();
  const isGpsBlocked = row.location_status === 'gps_off' || row.location_status === 'permission_denied';
  if (options?.isStoreCourierOnDuty) {
    if (silentFor > IDLE_SILENCE_MS) return { state: 'offline', stoppedSince: null };
    if (isGpsBlocked) return { state: 'gps_off', stoppedSince: null };
    const movedAt = row.last_moved_at ? new Date(row.last_moved_at).getTime() : 0;
    if (movedAt && nowMs - movedAt <= MOVING_WINDOW_MS) return { state: 'moving', stoppedSince: null };
    return { state: 'stopped', stoppedSince: row.last_moved_at };
  }
  if (row.receiving) {
    if (silentFor > RECEIVING_SILENCE_MS) return { state: 'lost', stoppedSince: null };
    if (isGpsBlocked) return { state: 'gps_off', stoppedSince: null };
    const movedAt = row.last_moved_at ? new Date(row.last_moved_at).getTime() : 0;
    if (movedAt && nowMs - movedAt <= MOVING_WINDOW_MS) return { state: 'moving', stoppedSince: null };
    return { state: 'stopped', stoppedSince: row.last_moved_at };
  }
  if (silentFor > IDLE_SILENCE_MS) return { state: 'offline', stoppedSince: null };
  if (isGpsBlocked) return { state: 'gps_off', stoppedSince: null };
  return { state: 'off', stoppedSince: null };
}

export type CourierPushReachability = 'ready' | 'muted' | 'no_device';

export type CourierDispatchStats = {
  total: number;
  reached: number;
  notReached: number;
  accepted: number;
  declined: number;
  takenByOther: number;
  expired: number;
  pending: number;
};

/** Summarizes device reachability and dispatch notification counters per courier. */
export function summarizeCourierDispatchStats(params: {
  courierIds: Iterable<string>;
  devices: Array<{ user_id: string; enabled?: boolean | null; muted?: boolean | null }>;
  requests: Array<{
    courier_id: string;
    status?: string | null;
    expires_at?: string | null;
    push_status?: string | null;
  }>;
  nowMs?: number;
}): Map<string, { pushReachability: CourierPushReachability; dispatchStats: CourierDispatchStats }> {
  const nowMs = params.nowMs ?? Date.now();
  const deviceFlagsByUser = new Map<string, { hasUnmuted: boolean; hasMuted: boolean }>();

  for (const d of params.devices || []) {
    if (!d?.user_id || d.enabled === false) continue;
    const uid = String(d.user_id);
    const cur = deviceFlagsByUser.get(uid) || { hasUnmuted: false, hasMuted: false };
    if (d.muted === true) cur.hasMuted = true;
    else cur.hasUnmuted = true;
    deviceFlagsByUser.set(uid, cur);
  }

  const out = new Map<string, { pushReachability: CourierPushReachability; dispatchStats: CourierDispatchStats }>();
  for (const rawId of params.courierIds) {
    const id = String(rawId);
    const flags = deviceFlagsByUser.get(id);
    const pushReachability: CourierPushReachability = flags?.hasUnmuted
      ? 'ready'
      : flags?.hasMuted
      ? 'muted'
      : 'no_device';
    out.set(id, {
      pushReachability,
      dispatchStats: {
        total: 0,
        reached: 0,
        notReached: 0,
        accepted: 0,
        declined: 0,
        takenByOther: 0,
        expired: 0,
        pending: 0,
      },
    });
  }

  for (const r of params.requests || []) {
    const cid = String(r?.courier_id || '');
    const entry = out.get(cid);
    if (!entry) continue;
    const stats = entry.dispatchStats;
    stats.total += 1;

    const pushStatus = r.push_status ? String(r.push_status).trim().toLowerCase() : '';
    if (pushStatus === 'no_device' || pushStatus === 'failed') {
      stats.notReached += 1;
    } else if (pushStatus === 'sent' || pushStatus === 'muted') {
      stats.reached += 1;
    } else if (entry.pushReachability === 'no_device') {
      stats.notReached += 1;
    } else {
      stats.reached += 1;
    }

    const status = String(r.status || '').trim().toLowerCase();
    if (status === 'accepted') {
      stats.accepted += 1;
    } else if (status === 'declined') {
      stats.declined += 1;
    } else if (status === 'taken_by_other') {
      stats.takenByOther += 1;
    } else if (status === 'pending') {
      const expMs = r.expires_at ? new Date(r.expires_at).getTime() : 0;
      if (expMs > 0 && expMs <= nowMs) {
        stats.expired += 1;
      } else {
        stats.pending += 1;
      }
    }
  }

  return out;
}

export type DispatchSearchSummary = {
  orderId: string;
  /** null when couriers were asked without the server's own search. */
  status: 'searching' | 'exhausted' | null;
  round: number;
  startedAt: string | null;
  /** Couriers whose phone still shows the offer. */
  asked: number;
};

/** How many times couriers were called: at once, then at the steps of sangoub_dispatch_sweep that remind them. */
export const dispatchRound = (step: number) => (step >= 6 ? 4 : step >= 3 ? 3 : step >= 1 ? 2 : 1);

/** What the live map shows for the orders still waiting for a courier. */
export function summarizeDispatchSearches(
  searches: Array<{ order_id: string; status: 'searching' | 'exhausted'; step: number; started_at: string }>,
  openOffers: Array<{ order_id: string }>,
): DispatchSearchSummary[] {
  const out = new Map<string, DispatchSearchSummary>();
  for (const row of searches) {
    out.set(row.order_id, {
      orderId: row.order_id, status: row.status, round: dispatchRound(row.step),
      startedAt: row.started_at, asked: 0,
    });
  }
  for (const { order_id: orderId } of openOffers) {
    const entry = out.get(orderId) ?? { orderId, status: null, round: 1, startedAt: null, asked: 0 };
    entry.asked += 1;
    out.set(orderId, entry);
  }
  return [...out.values()];
}

/** Whether a courier account should be shown on the live admin map/roster. */
export function isCourierVisibleOnLiveMap(
  courierStatus: unknown,
  hasActiveOrder = false,
): boolean {
  if (hasActiveOrder) return true;
  const normalized = String(courierStatus ?? '').trim().toLowerCase();
  return normalized === '' || normalized === 'active' || normalized === 'approved';
}

type PresenceClient = {
  from(table: string): any;
};

/** Stores an update; failures are logged and never block the caller. */
export async function recordCourierPresence(client: PresenceClient, courierId: string, update: PresenceUpdate) {
  try {
    const { data: prev, error: readError } = await client.from('courier_presence')
      .select('*').eq('courier_id', courierId).maybeSingle();
    if (readError) throw readError;
    const row = nextPresenceRow(courierId, (prev as PresenceRow | null) ?? null, update, new Date().toISOString());
    const { error } = await client.from('courier_presence').upsert(row, { onConflict: 'courier_id' });
    if (error) {
      const msg = String((error as any)?.message || '');
      const code = String((error as any)?.code || '');
      if (code === '42703' || msg.includes('location_status')) {
        const { location_status: _dropped, ...legacyRow } = row;
        const retry = await client.from('courier_presence').upsert(legacyRow, { onConflict: 'courier_id' });
        if (retry.error) throw retry.error;
        return;
      }
      throw error;
    }
  } catch (error) {
    console.warn('Courier presence update failed:', error);
  }
}
