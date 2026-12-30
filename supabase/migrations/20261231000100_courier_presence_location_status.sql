-- Optional location telemetry so the admin fleet map can distinguish
-- "GPS switched off" and "permission denied" from "app closed".
alter table public.courier_presence
  add column if not exists location_status text
  check (location_status is null or location_status in ('ok', 'gps_off', 'permission_denied', 'unknown'));
