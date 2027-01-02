-- Migration 0036: Auto-initialize missing simulation_trips rows inside step_simulated_trip
-- and authorize the assigned driver (in addition to patient and admin) to step a simulated trip.
-- Fixes SIMULATION_NOT_INITIALIZED leaving simulated ambulances stuck at base chowks after acceptance.
-- Preserves all 0011, 0034, and 0035 guarantees (no ambulances.updated_at, strict is_simulated = true,
-- smooth multi-step interpolation without teleporting, assigned -> en_route on first tick).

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
  v_dest_lat DOUBLE PRECISION;
  v_dest_lng DOUBLE PRECISION;
  v_points JSONB := '[]'::jsonb;
  v_steps INTEGER := 12;
  v_i INTEGER;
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

  -- Authorize admin, owning patient, OR assigned driver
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

  -- Idempotently auto-initialize simulation_trips if missing (fixes SIMULATION_NOT_INITIALIZED)
  IF NOT FOUND THEN
    IF v_req.status = 'in_transit' AND v_req.hospital_lat IS NOT NULL AND v_req.hospital_lng IS NOT NULL THEN
      v_dest_lat := v_req.hospital_lat;
      v_dest_lng := v_req.hospital_lng;
    ELSE
      v_dest_lat := v_req.pickup_lat;
      v_dest_lng := v_req.pickup_lng;
    END IF;

    FOR v_i IN 0..v_steps LOOP
      v_points := v_points || jsonb_build_array(
        jsonb_build_array(
          v_amb.lng + ((v_dest_lng - v_amb.lng) * v_i::DOUBLE PRECISION / v_steps::DOUBLE PRECISION),
          v_amb.lat + ((v_dest_lat - v_amb.lat) * v_i::DOUBLE PRECISION / v_steps::DOUBLE PRECISION)
        )
      );
    END LOOP;

    INSERT INTO public.simulation_trips (
      request_id, ambulance_id, route_points, current_index, total_steps, is_paused, last_stepped_at
    )
    VALUES (
      p_request_id, v_amb.id, v_points, 0, v_steps + 1, false, now() - interval '3 seconds'
    )
    ON CONFLICT (request_id) DO NOTHING;

    SELECT * INTO v_sim
    FROM public.simulation_trips
    WHERE request_id = p_request_id
    FOR UPDATE;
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
