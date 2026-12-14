-- 0004_simulated_only_dispatch.sql
-- ResQNow Phase 3B-B: Enforce strict simulated-only dispatch when p_prefer_simulated = true
-- Additive migration: replaces create_and_dispatch_request and reject_assigned_request
-- with identical signatures, SECURITY DEFINER, search_path, and EXECUTE grants.

-- 1. create_and_dispatch_request (strictly simulated-only when p_prefer_simulated = true)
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

  IF p_emergency_type NOT IN ('cardiac', 'trauma', 'maternity', 'general') THEN
    RAISE EXCEPTION 'INVALID_EMERGENCY_TYPE';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext(v_uid::text));

  SELECT id, status INTO v_existing_id, v_existing_status
  FROM public.emergency_requests
  WHERE patient_id = v_uid
    AND status IN ('requested', 'assigned', 'en_route', 'arrived', 'in_transit')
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
  ORDER BY a.location <-> v_pickup_point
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
      AND status IN ('requested', 'assigned', 'en_route', 'arrived', 'in_transit')
    LIMIT 1;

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
END;
$$;

-- 2. reject_assigned_request (preserves simulated-only isolation on reassignment)
CREATE OR REPLACE FUNCTION public.reject_assigned_request(
  p_request_id UUID,
  p_reason TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions, pg_temp
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_role TEXT;
  v_req RECORD;
  v_rejected_amb RECORD;
  v_next_amb RECORD;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'UNAUTHORIZED';
  END IF;

  v_role := public.get_my_role();

  SELECT * INTO v_req
  FROM public.emergency_requests
  WHERE id = p_request_id
  FOR UPDATE;

  IF v_req.id IS NULL THEN
    RAISE EXCEPTION 'REQUEST_NOT_FOUND';
  END IF;

  IF v_req.status <> 'assigned' OR v_req.ambulance_id IS NULL THEN
    RAISE EXCEPTION 'INVALID_TRANSITION';
  END IF;

  SELECT * INTO v_rejected_amb
  FROM public.ambulances
  WHERE id = v_req.ambulance_id
  FOR UPDATE;

  IF v_role <> 'admin' AND (v_rejected_amb.driver_id IS NULL OR v_rejected_amb.driver_id <> v_uid) THEN
    RAISE EXCEPTION 'UNAUTHORIZED';
  END IF;

  UPDATE public.ambulances
  SET status = CASE
    WHEN v_rejected_amb.driver_availability = 'online' OR v_rejected_amb.is_simulated = true THEN 'available'
    ELSE 'offline'
  END
  WHERE id = v_rejected_amb.id;

  INSERT INTO public.request_status_logs (request_id, from_status, to_status, actor_id, reason)
  VALUES (p_request_id, 'assigned', 'rejected', v_uid, p_reason);

  SELECT
    a.id,
    a.is_simulated,
    ROUND(extensions.ST_Distance(a.location, v_req.pickup_location))::INTEGER AS dist_m
  INTO v_next_amb
  FROM public.ambulances a
  WHERE a.status = 'available'
    AND a.is_active = true
    AND (a.driver_availability = 'online' OR a.is_simulated = true)
    AND (NOT v_req.is_simulated OR a.is_simulated = true)
    AND extensions.ST_DWithin(a.location, v_req.pickup_location, 25000)
    AND a.id <> v_rejected_amb.id
  ORDER BY a.location <-> v_req.pickup_location
  LIMIT 1
  FOR UPDATE SKIP LOCKED;

  IF v_next_amb.id IS NOT NULL THEN
    UPDATE public.ambulances
    SET status = 'assigned'
    WHERE id = v_next_amb.id;

    UPDATE public.emergency_requests
    SET
      ambulance_id = v_next_amb.id,
      status = 'assigned',
      assigned_at = now(),
      distance_meters = v_next_amb.dist_m,
      is_simulated = v_next_amb.is_simulated
    WHERE id = p_request_id;

    INSERT INTO public.request_status_logs (request_id, from_status, to_status, actor_id)
    VALUES (p_request_id, 'rejected', 'assigned', v_uid);

    RETURN jsonb_build_object(
      'success', true,
      'reassigned', true,
      'new_ambulance_id', v_next_amb.id,
      'status', 'assigned'
    );
  ELSE
    UPDATE public.emergency_requests
    SET ambulance_id = NULL, status = 'no_ambulance'
    WHERE id = p_request_id;

    INSERT INTO public.request_status_logs (request_id, from_status, to_status, actor_id, reason)
    VALUES (p_request_id, 'rejected', 'no_ambulance', v_uid, 'NO_AMBULANCE_AVAILABLE');

    RETURN jsonb_build_object(
      'success', true,
      'reassigned', false,
      'new_ambulance_id', NULL,
      'status', 'no_ambulance'
    );
  END IF;
END;
$$;

-- Preserve hardened EXECUTE grants
REVOKE ALL ON FUNCTION public.create_and_dispatch_request(DOUBLE PRECISION, DOUBLE PRECISION, TEXT, TEXT, TEXT, BOOLEAN) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_and_dispatch_request(DOUBLE PRECISION, DOUBLE PRECISION, TEXT, TEXT, TEXT, BOOLEAN) TO authenticated;

REVOKE ALL ON FUNCTION public.reject_assigned_request(UUID, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.reject_assigned_request(UUID, TEXT) TO authenticated;
