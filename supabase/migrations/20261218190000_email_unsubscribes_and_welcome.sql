-- Campaign emails carry an unsubscribe link. Addresses that used it are kept
-- here, and the server leaves them out of every later campaign. Only the
-- server (service role) reads or writes this table.
create table if not exists public.email_unsubscribes (
  email text primary key check (email = lower(email)),
  created_at timestamptz not null default now()
);
alter table public.email_unsubscribes enable row level security;
revoke all on public.email_unsubscribes from anon, authenticated;

-- The welcome email goes once, after a customer's first sign-in. Accounts
-- that already exist are marked as welcomed so they do not get it now.
alter table public.profiles add column if not exists welcome_email_sent_at timestamptz;
update public.profiles set welcome_email_sent_at = now() where welcome_email_sent_at is null;
