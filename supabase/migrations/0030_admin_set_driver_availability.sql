-- Phase 37: Admin-only RPC to set driver availability (online/offline)
-- Rejects changes during active trips; triggers reset_simulated_ambulance_to_base() when going offline.

CREATE OR REPLACE FUNCTION public.admin_set_driver_availability(
  p_ambulance_id UUID,
  p_availability TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions, pg_temp
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_role TEXT;
  v_amb RECORD;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'UNAUTHORIZED';
  END IF;

  v_role := public.get_my_role();
  IF v_role IS NULL OR v_role <> 'admin' THEN
    RAISE EXCEPTION 'UNAUTHORIZED';
  END IF;

  IF p_availability IS NULL OR p_availability NOT IN ('online', 'offline') THEN
    RAISE EXCEPTION 'INVALID_AVAILABILITY';
  END IF;

  SELECT * INTO v_amb
  FROM public.ambulances
  WHERE id = p_ambulance_id
  FOR UPDATE;

  IF v_amb.id IS NULL THEN
    RAISE EXCEPTION 'AMBULANCE_NOT_FOUND';
  END IF;

  IF v_amb.status IN ('assigned', 'en_route', 'arrived', 'in_transit') THEN
    RAISE EXCEPTION 'AMBULANCE_IN_ACTIVE_TRIP';
  END IF;

  UPDATE public.ambulances
  SET driver_availability = p_availability
  WHERE id = p_ambulance_id;

  RETURN jsonb_build_object(
    'success', true,
    'ambulance_id', p_ambulance_id,
    'driver_availability', p_availability
  );
END;
$$;

REVOKE ALL ON FUNCTION public.admin_set_driver_availability(UUID, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_set_driver_availability(UUID, TEXT) TO authenticated;
