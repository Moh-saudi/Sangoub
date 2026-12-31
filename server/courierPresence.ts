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
