-- create_sangoub_order is SECURITY DEFINER, takes the customer id and every
-- total from its caller, and does not read product prices. Only the order
-- API calls it, with the service role, after pricing the cart on the server.
-- Browsers could call it directly and save an order for any customer at any
-- price, so only the service role may run it.
REVOKE EXECUTE ON FUNCTION public.create_sangoub_order(uuid, text, jsonb, jsonb, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.create_sangoub_order(uuid, text, jsonb, jsonb, text) TO service_role;
