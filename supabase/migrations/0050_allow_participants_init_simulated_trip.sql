-- Migration 0050 (NOT executed): Allow assigned patient & driver (in addition to
-- admin and service_role) to call public.init_simulated_trip for their own active
-- simulated request, and allow 'in_transit' for hospital-leg initialization.
-- Root cause (Phase 80): 0003_dispatch_and_rpcs.sql restricted init_simulated_trip
-- to service_role/admin only and excluded 'in_transit', causing useSimulationTicker
-- to receive UNAUTHORIZED and never set readyLegKey (freezing the ambulance marker).
-- Note: public.step_simulated_trip (migration 0048, live) already authorizes
-- admin, assigned patient, and assigned driver.

CREATE OR REPLACE FUNCTION public.init_simulated_trip(
  p_request_id UUID,
  p_route_points JSONB
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions, pg_temp
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_is_service BOOLEAN := COALESCE(current_setting('request.jwt.claim.role', true), '') = 'service_role';
  v_role TEXT := public.get_my_role();
  v_req RECORD;
  v_amb RECORD;
  v_len INTEGER;
  v_pt JSONB;
  v_lng DOUBLE PRECISION;
  v_lat DOUBLE PRECISION;
BEGIN
  IF NOT v_is_service AND v_uid IS NULL THEN
    RAISE EXCEPTION 'UNAUTHORIZED';
  END IF;

  IF p_route_points IS NULL OR jsonb_typeof(p_route_points) <> 'array' THEN
    RAISE EXCEPTION 'INVALID_ROUTE_POINTS';
  END IF;

  v_len := jsonb_array_length(p_route_points);
  IF v_len < 2 OR v_len > 500 THEN
    RAISE EXCEPTION 'INVALID_ROUTE_POINTS';
  END IF;

  FOR v_pt IN SELECT * FROM jsonb_array_elements(p_route_points) LOOP
    IF jsonb_typeof(v_pt) <> 'array'
       OR jsonb_array_length(v_pt) <> 2
       OR jsonb_typeof(v_pt -> 0) <> 'number'
       OR jsonb_typeof(v_pt -> 1) <> 'number' THEN
      RAISE EXCEPTION 'INVALID_ROUTE_POINTS';
    END IF;
    v_lng := (v_pt ->> 0)::DOUBLE PRECISION;
    v_lat := (v_pt ->> 1)::DOUBLE PRECISION;
    IF v_lng < -180 OR v_lng > 180 OR v_lat < -90 OR v_lat > 90 THEN
      RAISE EXCEPTION 'INVALID_ROUTE_POINTS';
    END IF;
  END LOOP;

  SELECT * INTO v_req
  FROM public.emergency_requests
  WHERE id = p_request_id
  FOR UPDATE;

  IF v_req.id IS NULL OR v_req.is_simulated = false OR v_req.ambulance_id IS NULL THEN
    RAISE EXCEPTION 'INVALID_SIMULATED_REQUEST';
  END IF;

  SELECT * INTO v_amb
  FROM public.ambulances
  WHERE id = v_req.ambulance_id
  FOR UPDATE;

  IF NOT FOUND OR v_amb.is_simulated IS NOT TRUE THEN
    RAISE EXCEPTION 'INVALID_SIMULATED_AMBULANCE';
  END IF;

  IF NOT v_is_service
     AND v_role <> 'admin'
     AND v_req.patient_id <> v_uid
     AND (v_amb.driver_id IS NULL OR v_amb.driver_id <> v_uid)
  THEN
    RAISE EXCEPTION 'UNAUTHORIZED';
  END IF;

  IF v_req.status NOT IN ('assigned', 'en_route', 'in_transit') THEN
    RETURN jsonb_build_object('success', false, 'reason', 'TRIP_NOT_ACTIVE');
  END IF;

  INSERT INTO public.simulation_trips (
    request_id, ambulance_id, route_points, current_index, total_steps, is_paused, last_stepped_at
  )
  VALUES (
    p_request_id, v_req.ambulance_id, p_route_points, 0, v_len, false, now() - interval '3 seconds'
  )
  ON CONFLICT (request_id) DO UPDATE
  SET
    ambulance_id = EXCLUDED.ambulance_id,
    route_points = EXCLUDED.route_points,
    current_index = 0,
    total_steps = EXCLUDED.total_steps,
    is_paused = false,
    last_stepped_at = now() - interval '3 seconds';

  RETURN jsonb_build_object(
    'success', true,
    'request_id', p_request_id,
    'total_steps', v_len
  );
END;
$$;

REVOKE ALL ON FUNCTION public.init_simulated_trip(UUID, JSONB) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.init_simulated_trip(UUID, JSONB) TO authenticated;
