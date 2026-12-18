-- Customers choose in their account settings whether the invoice of each
-- delivered order comes to their email. It is on unless they turn it off.
-- Only the server (service role) changes it, through /api/customer-emails.
alter table public.profiles add column if not exists email_invoices boolean not null default true;
