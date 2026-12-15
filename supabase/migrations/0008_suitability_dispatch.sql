-- 0008_suitability_dispatch.sql
-- ResQNow Phase 5A: Suitability-Aware Simulated Ambulance Dispatch
-- Additive migration: replaces create_and_dispatch_request to rank available
-- ambulances by emergency suitability first, then geographic distance.
-- Preserves all 0005 security, ownership, active-status, and simulated-only rules.

CREATE OR REPLACE FUNCTION public.create_and_dispatch_request(
  p_lat DOUBLE PRECISION,
  p_lng DOUBLE PRECISION,
  p_emergency_type TEXT DEFAULT 'general',
  p_notes TEXT DEFAULT NULL,
  p_pickup_address TEXT DEFAULT NULL,
  p_prefer_simulated BOOLEAN DEFAULT false
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions, pg_temp
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_role TEXT;
  v_pickup_point extensions.GEOGRAPHY;
  v_existing_id UUID;
  v_existing_status TEXT;
  v_request_id UUID;
  v_amb RECORD;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'UNAUTHORIZED';
  END IF;

  v_role := public.get_my_role();
  IF v_role NOT IN ('patient', 'admin') THEN
    RAISE EXCEPTION 'FORBIDDEN_ROLE';
  END IF;

  IF p_lat IS NULL OR p_lng IS NULL OR p_lat < -90 OR p_lat > 90 OR p_lng < -180 OR p_lng > 180 THEN
    RAISE EXCEPTION 'INVALID_COORDINATES';
  END IF;

  IF p_emergency_type IS NULL OR p_emergency_type NOT IN ('cardiac', 'trauma', 'maternity', 'general') THEN
    RAISE EXCEPTION 'INVALID_EMERGENCY_TYPE';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext(v_uid::text));

  SELECT id, status INTO v_existing_id, v_existing_status
  FROM public.emergency_requests
  WHERE patient_id = v_uid
    AND status IN ('requested', 'assigned', 'en_route', 'in_transit')
  LIMIT 1;

  IF v_existing_id IS NOT NULL THEN
    RETURN jsonb_build_object(
      'success', false,
      'assigned', false,
      'request_id', v_existing_id,
      'ambulance_id', NULL,
      'status', v_existing_status,
      'distance_meters', NULL,
      'is_simulated', false,
      'reason', 'DUPLICATE_ACTIVE_REQUEST'
    );
  END IF;

  v_pickup_point := extensions.ST_SetSRID(extensions.ST_MakePoint(p_lng, p_lat), 4326)::extensions.GEOGRAPHY;

  INSERT INTO public.emergency_requests (
    patient_id, status, emergency_type, notes, pickup_location, pickup_lat, pickup_lng, pickup_address
  )
  VALUES (
    v_uid, 'requested', p_emergency_type, p_notes, v_pickup_point, p_lat, p_lng, p_pickup_address
  )
  RETURNING id INTO v_request_id;

  SELECT
    a.id,
    a.is_simulated,
    ROUND(extensions.ST_Distance(a.location, v_pickup_point))::INTEGER AS dist_m
  INTO v_amb
  FROM public.ambulances a
  WHERE a.status = 'available'
    AND a.is_active = true
    AND (a.driver_availability = 'online' OR a.is_simulated = true)
    AND (NOT p_prefer_simulated OR a.is_simulated = true)
    AND extensions.ST_DWithin(a.location, v_pickup_point, 25000)
  ORDER BY
    CASE
      WHEN p_emergency_type IN ('cardiac', 'trauma') AND a.vehicle_type IN ('ALS', 'ICU') THEN 0
      WHEN p_emergency_type = 'maternity' AND a.vehicle_type = 'Maternity' THEN 0
      WHEN p_emergency_type = 'general' THEN 0
      ELSE 1
    END ASC,
    a.location <-> v_pickup_point ASC
  LIMIT 1
  FOR UPDATE SKIP LOCKED;

  IF v_amb.id IS NOT NULL THEN
    UPDATE public.ambulances
    SET status = 'assigned'
    WHERE id = v_amb.id;

    UPDATE public.emergency_requests
    SET
      ambulance_id = v_amb.id,
      status = 'assigned',
      assigned_at = now(),
      distance_meters = v_amb.dist_m,
      is_simulated = v_amb.is_simulated
    WHERE id = v_request_id;

    INSERT INTO public.request_status_logs (request_id, from_status, to_status, actor_id)
    VALUES (v_request_id, 'requested', 'assigned', v_uid);

    RETURN jsonb_build_object(
      'success', true,
      'assigned', true,
      'request_id', v_request_id,
      'ambulance_id', v_amb.id,
      'status', 'assigned',
      'distance_meters', v_amb.dist_m,
      'is_simulated', v_amb.is_simulated,
      'reason', NULL
    );
  ELSE
    UPDATE public.emergency_requests
    SET status = 'no_ambulance'
    WHERE id = v_request_id;

    INSERT INTO public.request_status_logs (request_id, from_status, to_status, actor_id, reason)
    VALUES (v_request_id, 'requested', 'no_ambulance', v_uid, 'NO_AMBULANCE_AVAILABLE');

    RETURN jsonb_build_object(
      'success', true,
      'assigned', false,
      'request_id', v_request_id,
      'ambulance_id', NULL,
      'status', 'no_ambulance',
      'distance_meters', NULL,
      'is_simulated', false,
      'reason', 'NO_AMBULANCE_AVAILABLE'
    );
  END IF;

EXCEPTION
  WHEN unique_violation THEN
    SELECT id, status INTO v_existing_id, v_existing_status
    FROM public.emergency_requests
    WHERE patient_id = v_uid
      AND status IN ('requested', 'assigned', 'en_route', 'in_transit')
    LIMIT 1;

    RETURN jsonb_build_object(
      'success', false,
      'assigned', false,
      'request_id', v_existing_id,
      'ambulance_id', NULL,
      'status', COALESCE(v_existing_status, 'requested'),
      'distance_meters', NULL,
      'is_simulated', false,
      'reason', 'DUPLICATE_ACTIVE_REQUEST'
    );
END;
$$;

REVOKE ALL ON FUNCTION public.create_and_dispatch_request(DOUBLE PRECISION, DOUBLE PRECISION, TEXT, TEXT, TEXT, BOOLEAN) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_and_dispatch_request(DOUBLE PRECISION, DOUBLE PRECISION, TEXT, TEXT, TEXT, BOOLEAN) TO authenticated;
