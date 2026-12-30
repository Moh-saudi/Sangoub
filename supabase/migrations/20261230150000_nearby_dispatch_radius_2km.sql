-- Allow the nearby courier search to reach up to 5 km and use 2 km. 500 m
-- left the cashier's courier list empty when the nearest free courier was
-- about 1 km away.
alter table public.nearby_dispatch_settings
  drop constraint if exists nearby_dispatch_settings_radius_meters_check;
alter table public.nearby_dispatch_settings
  add constraint nearby_dispatch_settings_radius_meters_check
  check (radius_meters between 200 and 5000);
alter table public.nearby_dispatch_settings alter column radius_meters set default 2000;
update public.nearby_dispatch_settings set radius_meters = 2000 where id and radius_meters < 2000;
