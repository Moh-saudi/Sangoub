begin;

alter table public.notification_campaigns
  add column if not exists channels text[] not null default array['push']::text[],
  add column if not exists email_recipient_count integer not null default 0 check (email_recipient_count >= 0),
  add column if not exists email_sent_count integer not null default 0 check (email_sent_count >= 0),
  add column if not exists email_failed_count integer not null default 0 check (email_failed_count >= 0),
  add column if not exists email_delivery_status text not null default 'not_requested'
    check (email_delivery_status in ('not_requested', 'delivered', 'partial', 'failed', 'unconfigured', 'no_recipients')),
  add column if not exists email_error text;

notify pgrst, 'reload schema';
commit;
