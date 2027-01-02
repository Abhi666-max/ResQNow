-- Migration 0048 (PROPOSED — NOT EXECUTED): Remove straight-line fallback from step_simulated_trip
-- Root cause: When simulation_trips had no row yet (race before init_simulated_trip completed
-- or when road routing failed), step_simulated_trip fabricated a straight-line diagonal path
-- directly from ambulance coords to destination coords using v_steps = 6.
-- Fix: Remove straight-line synthesis and return ROUTE_NOT_INITIALIZED instead so simulated
-- ambulances ONLY move along genuine road-following route geometry seeded by init_simulated_trip.

CREATE OR REPLACE FUNCTION public.step_simulated_trip(
  p_request_id UUID
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions, pg_temp
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_role TEXT;
  v_sim RECORD;
  v_req RECORD;
  v_amb RECORD;
  v_next_index INTEGER;
  v_pt JSONB;
  v_lng DOUBLE PRECISION;
  v_lat DOUBLE PRECISION;
  v_next_status TEXT;
  v_amb_status TEXT;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'UNAUTHORIZED';
  END IF;

  v_role := public.get_my_role();

  SELECT * INTO v_req
  FROM public.emergency_requests
  WHERE id = p_request_id
  FOR UPDATE;

  IF v_req.id IS NULL OR v_req.is_simulated = false THEN
    RETURN jsonb_build_object('success', false, 'stepped', false, 'reason', 'INVALID_SIMULATED_REQUEST');
  END IF;

  IF v_req.ambulance_id IS NULL THEN
    RETURN jsonb_build_object('success', false, 'stepped', false, 'reason', 'NO_AMBULANCE_ASSIGNED');
  END IF;

  SELECT * INTO v_amb
  FROM public.ambulances
  WHERE id = v_req.ambulance_id
  FOR UPDATE;

  IF NOT FOUND OR v_amb.is_simulated IS NOT TRUE THEN
    RETURN jsonb_build_object('success', false, 'stepped', false, 'reason', 'INVALID_SIMULATED_AMBULANCE');
  END IF;

  IF v_role <> 'admin'
     AND v_req.patient_id <> v_uid
     AND (v_amb.driver_id IS NULL OR v_amb.driver_id <> v_uid) THEN
    RAISE EXCEPTION 'UNAUTHORIZED';
  END IF;

  IF v_req.status NOT IN ('assigned', 'en_route', 'in_transit') THEN
    RETURN jsonb_build_object('success', false, 'stepped', false, 'reason', 'TRIP_NOT_ACTIVE');
  END IF;

  SELECT * INTO v_sim
  FROM public.simulation_trips
  WHERE request_id = p_request_id
  FOR UPDATE;

  IF NOT FOUND OR v_sim.total_steps < 2 OR jsonb_array_length(COALESCE(v_sim.route_points, '[]'::jsonb)) < 2 THEN
    RETURN jsonb_build_object('success', false, 'stepped', false, 'reason', 'ROUTE_NOT_INITIALIZED');
  END IF;

  IF v_sim.is_paused THEN
    RETURN jsonb_build_object('success', true, 'stepped', false, 'reason', 'PAUSED');
  END IF;

  IF v_sim.last_stepped_at > now() - interval '500 milliseconds' THEN
    RETURN jsonb_build_object('success', true, 'stepped', false, 'reason', 'THROTTLED');
  END IF;

  v_next_index := LEAST(v_sim.current_index + 1, v_sim.total_steps - 1);
  v_pt := v_sim.route_points -> v_next_index;
  v_lng := (v_pt ->> 0)::DOUBLE PRECISION;
  v_lat := (v_pt ->> 1)::DOUBLE PRECISION;

  IF v_req.status = 'in_transit' THEN
    -- Never auto-complete in_transit; require explicit driver confirmation at the hospital.
    v_next_status := 'in_transit';
    v_amb_status := 'in_transit';
  ELSIF v_req.status = 'assigned' THEN
    v_next_status := 'en_route';
    v_amb_status := 'en_route';
  ELSE
    v_next_status := CASE
      WHEN v_next_index >= v_sim.total_steps - 1 THEN 'arrived'
      ELSE 'en_route'
    END;
    v_amb_status := v_next_status;
  END IF;

  UPDATE public.ambulances
  SET
    location = extensions.ST_SetSRID(extensions.ST_MakePoint(v_lng, v_lat), 4326)::extensions.GEOGRAPHY,
    lat = v_lat,
    lng = v_lng,
    status = v_amb_status,
    last_location_at = now()
  WHERE id = v_sim.ambulance_id
    AND is_simulated = true;

  IF v_req.status <> v_next_status THEN
    UPDATE public.emergency_requests
    SET
      status = v_next_status,
      en_route_at = CASE WHEN v_next_status = 'en_route' AND en_route_at IS NULL THEN now() ELSE en_route_at END,
      arrived_at = CASE WHEN v_next_status = 'arrived' THEN now() ELSE arrived_at END
    WHERE id = p_request_id;

    INSERT INTO public.request_status_logs (request_id, from_status, to_status, actor_id, reason)
    VALUES (p_request_id, v_req.status, v_next_status, v_uid, 'SIMULATION_STEP');
  END IF;

  UPDATE public.simulation_trips
  SET
    current_index = v_next_index,
    last_stepped_at = now()
  WHERE request_id = p_request_id;

  RETURN jsonb_build_object(
    'success', true,
    'stepped', true,
    'current_index', v_next_index,
    'total_steps', v_sim.total_steps,
    'status', v_next_status,
    'lat', v_lat,
    'lng', v_lng
  );
END;
$$;
