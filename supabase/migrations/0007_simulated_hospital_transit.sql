-- 0007_simulated_hospital_transit.sql
-- ResQNow Phase 4: Simulated Hospital Transit (arrived -> in_transit -> completed)
-- Additive migration: adds start_simulated_hospital_transit and updates step_simulated_trip.

CREATE OR REPLACE FUNCTION public.start_simulated_hospital_transit(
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
  v_role TEXT;
  v_req RECORD;
  v_total INTEGER;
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

  IF v_req.is_simulated = false THEN
    RAISE EXCEPTION 'INVALID_SIMULATED_REQUEST';
  END IF;

  IF v_role <> 'admin' AND v_req.patient_id <> v_uid THEN
    RAISE EXCEPTION 'UNAUTHORIZED';
  END IF;

  IF v_req.status <> 'arrived' THEN
    RETURN jsonb_build_object(
      'success', false,
      'started', false,
      'status', v_req.status,
      'reason', 'INVALID_STATUS_FOR_TRANSIT'
    );
  END IF;

  IF p_route_points IS NULL OR jsonb_typeof(p_route_points) <> 'array' THEN
    RAISE EXCEPTION 'INVALID_ROUTE_POINTS';
  END IF;

  v_total := jsonb_array_length(p_route_points);
  IF v_total < 2 OR v_total > 500 THEN
    RAISE EXCEPTION 'INVALID_ROUTE_LENGTH';
  END IF;

  UPDATE public.emergency_requests
  SET status = 'in_transit'
  WHERE id = p_request_id;

  IF v_req.ambulance_id IS NOT NULL THEN
    UPDATE public.ambulances
    SET status = 'in_transit'
    WHERE id = v_req.ambulance_id
      AND is_simulated = true;
  END IF;

  INSERT INTO public.request_status_logs (request_id, from_status, to_status, actor_id, reason)
  VALUES (p_request_id, 'arrived', 'in_transit', v_uid, 'SIMULATED_HOSPITAL_TRANSIT');

  INSERT INTO public.simulation_trips (
    request_id,
    ambulance_id,
    route_points,
    total_steps,
    current_index,
    is_paused,
    last_stepped_at
  )
  VALUES (
    p_request_id,
    v_req.ambulance_id,
    p_route_points,
    v_total,
    0,
    false,
    now() - interval '3 seconds'
  )
  ON CONFLICT (request_id) DO UPDATE
  SET
    route_points = EXCLUDED.route_points,
    total_steps = EXCLUDED.total_steps,
    current_index = 0,
    is_paused = false,
    last_stepped_at = now() - interval '3 seconds';

  RETURN jsonb_build_object(
    'success', true,
    'started', true,
    'status', 'in_transit',
    'total_steps', v_total
  );
END;
$$;

REVOKE ALL ON FUNCTION public.start_simulated_hospital_transit(UUID, JSONB) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.start_simulated_hospital_transit(UUID, JSONB) TO authenticated;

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

  SELECT * INTO v_sim
  FROM public.simulation_trips
  WHERE request_id = p_request_id
  FOR UPDATE;

  IF v_sim.request_id IS NULL THEN
    RETURN jsonb_build_object('success', false, 'stepped', false, 'reason', 'SIMULATION_NOT_INITIALIZED');
  END IF;

  SELECT * INTO v_req
  FROM public.emergency_requests
  WHERE id = p_request_id
  FOR UPDATE;

  IF v_req.id IS NULL OR v_req.is_simulated = false THEN
    RETURN jsonb_build_object('success', false, 'stepped', false, 'reason', 'INVALID_SIMULATED_REQUEST');
  END IF;

  IF v_role <> 'admin' AND v_req.patient_id <> v_uid THEN
    RAISE EXCEPTION 'UNAUTHORIZED';
  END IF;

  IF v_req.status NOT IN ('assigned', 'en_route', 'in_transit') THEN
    RETURN jsonb_build_object('success', false, 'stepped', false, 'reason', 'TRIP_NOT_ACTIVE');
  END IF;

  IF v_sim.is_paused THEN
    RETURN jsonb_build_object('success', true, 'stepped', false, 'reason', 'PAUSED');
  END IF;

  IF v_sim.last_stepped_at > now() - interval '2 seconds' THEN
    RETURN jsonb_build_object('success', true, 'stepped', false, 'reason', 'THROTTLED');
  END IF;

  v_next_index := LEAST(v_sim.current_index + 1, v_sim.total_steps - 1);
  v_pt := v_sim.route_points -> v_next_index;
  v_lng := (v_pt ->> 0)::DOUBLE PRECISION;
  v_lat := (v_pt ->> 1)::DOUBLE PRECISION;

  IF v_req.status = 'in_transit' THEN
    v_next_status := CASE
      WHEN v_next_index >= v_sim.total_steps - 1 THEN 'completed'
      ELSE 'in_transit'
    END;
    v_amb_status := CASE
      WHEN v_next_status = 'completed' THEN 'available'
      ELSE 'in_transit'
    END;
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
      arrived_at = CASE WHEN v_next_status = 'arrived' THEN now() ELSE arrived_at END,
      completed_at = CASE WHEN v_next_status = 'completed' THEN now() ELSE completed_at END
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

REVOKE ALL ON FUNCTION public.step_simulated_trip(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.step_simulated_trip(UUID) TO authenticated;
