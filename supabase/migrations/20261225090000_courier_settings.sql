-- Settings a courier controls from the app.
-- muted: this phone shows notifications without a sound.
-- off_duty: the courier stopped work. Only the server writes it (the profile
-- guard refuses direct changes), and the store sees it when choosing a courier.
alter table public.notification_devices
  add column if not exists muted boolean not null default false;
alter table public.profiles
  add column if not exists off_duty boolean not null default false;
