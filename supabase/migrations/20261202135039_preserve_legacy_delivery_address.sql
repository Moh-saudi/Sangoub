CREATE OR REPLACE FUNCTION public.manage_customer_address(p_action text, p_address_id uuid DEFAULT NULL, p_address jsonb DEFAULT NULL)
RETURNS public.customer_addresses
LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE
  customer uuid := auth.uid();
  target public.customer_addresses%ROWTYPE;
  selected public.customer_addresses%ROWTYPE;
  legacy_address text;
  legacy_details text;
  legacy_notes text;
BEGIN
  IF customer IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED' USING ERRCODE = '28000'; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended(customer::text, 0));

  IF p_action = 'add' THEN
    IF NOT EXISTS (SELECT 1 FROM public.customer_addresses WHERE customer_id = customer) THEN
      SELECT btrim(ministry), floor_number, room_number
        INTO legacy_address, legacy_details, legacy_notes FROM public.profiles WHERE id = customer;
      IF char_length(legacy_address) >= 5
         AND legacy_address NOT IN ('العاصمة وكافة المناطق', 'حدد موقع التوصيل', 'موقع محدد على الخريطة')
         AND legacy_address IS DISTINCT FROM btrim(p_address->>'fullAddress') THEN
        PERFORM public.save_customer_address(jsonb_build_object(
          'fullAddress', legacy_address, 'details', legacy_details, 'notes', legacy_notes
        ), true);
      END IF;
    END IF;
    SELECT * INTO selected FROM public.save_customer_address(p_address, NOT EXISTS (
      SELECT 1 FROM public.customer_addresses WHERE customer_id = customer AND is_default
    ));
    target := selected;
  ELSE
    SELECT * INTO target FROM public.customer_addresses
      WHERE id = p_address_id AND customer_id = customer FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'ADDRESS_NOT_FOUND' USING ERRCODE = 'P0002'; END IF;

    CASE p_action
      WHEN 'edit' THEN
        IF coalesce(btrim(p_address->>'fullAddress'), '') = '' THEN
          RAISE EXCEPTION 'ADDRESS_REQUIRED' USING ERRCODE = '22023';
        END IF;
        UPDATE public.customer_addresses
        SET full_address = btrim(p_address->>'fullAddress'), details = coalesce(p_address->>'details', ''),
            coordinates = p_address->'coordinates', updated_at = now()
        WHERE id = target.id AND customer_id = customer RETURNING * INTO selected;
      WHEN 'select' THEN
        UPDATE public.customer_addresses SET is_default = false, updated_at = now()
          WHERE customer_id = customer AND is_default AND id <> target.id;
        UPDATE public.customer_addresses SET is_default = true, updated_at = now()
          WHERE id = target.id AND customer_id = customer RETURNING * INTO selected;
      WHEN 'delete' THEN
        DELETE FROM public.customer_addresses WHERE id = target.id AND customer_id = customer;
        IF target.is_default THEN
          UPDATE public.customer_addresses SET is_default = true, updated_at = now()
          WHERE id = (
            SELECT id FROM public.customer_addresses WHERE customer_id = customer
              ORDER BY created_at DESC, id DESC LIMIT 1
          ) AND customer_id = customer RETURNING * INTO selected;
        END IF;
      ELSE
        RAISE EXCEPTION 'INVALID_ADDRESS_ACTION' USING ERRCODE = '22023';
    END CASE;
  END IF;

  IF selected.is_default OR (p_action = 'delete' AND target.is_default) THEN
    UPDATE public.profiles
      SET ministry = left(coalesce(selected.full_address, ''), 120),
          floor_number = left(coalesce(selected.details, ''), 60),
          room_number = left(coalesce(selected.notes, ''), 80)
      WHERE id = customer;
  END IF;
  RETURN selected;
END;
$$;

REVOKE ALL ON FUNCTION public.manage_customer_address(text, uuid, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.manage_customer_address(text, uuid, jsonb) TO authenticated;
