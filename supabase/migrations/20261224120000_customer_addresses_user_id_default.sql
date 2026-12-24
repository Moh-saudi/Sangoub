-- Saving an address failed for every customer: the legacy user_id column is
-- NOT NULL, but save_customer_address() fills only customer_id, so each
-- insert raised a not-null violation (HTTP 400) and the table stayed empty.
-- Fill user_id from the signed-in user, the same value customer_id gets.
alter table public.customer_addresses
  alter column user_id set default auth.uid();
