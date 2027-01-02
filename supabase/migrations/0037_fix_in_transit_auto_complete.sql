-- Migration 0037: Fix Phase 1 Bugs (Auto-completion & Driver returning to dashboard on Start Trip)
-- Root cause:
--   1. On arrived -> in_transit, simulation_trips still held the finished pickup route
--      (current_index = total_steps - 1).
--   2. On the very next step_simulated_trip tick, in_transit immediately jumped to 'completed'
--      and released the ambulance, causing BOTH Patient to see 'completed' AND Driver's
--      activeTrip to become null (sending Driver back to the main home/dashboard screen).
-- Fix:
--   1. advance_trip_status: When transitioning arrived -> in_transit for a simulated trip,
--      delete the old pickup simulation_trips row so step_simulated_trip cleanly builds the
--      fresh hospital route starting from current_index = 0.
--   2. step_simulated_trip: NEVER auto-complete in_transit -> completed. Keep the trip in
--      'in_transit' until the driver explicitly confirms completion via advance_trip_status.
-- Preserves all 0034, 0035, and 0036 guarantees (arrived cancellation, base chowk reset,
-- no ambulances.updated_at, strict is_simulated = true, driver/patient/admin stepping auth).

CREATE OR REPLACE FUNCTION public.advance_trip_status(
  p_request_id UUID,
  p_next_status TEXT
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
  v_amb RECORD;
  v_has_amb BOOLEAN := false;
  v_new_amb_status TEXT;
  v_pending_offer RECORD;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'UNAUTHORIZED';
  END IF;

  v_role := public.get_my_role();

  SELECT * INTO v_req
  FROM public.emergency_requests
  WHERE id = p_request_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'REQUEST_NOT_FOUND';
  END IF;

  -- Idempotent cancellation if already cancelled
  IF p_next_status = 'cancelled' AND v_req.status = 'cancelled' THEN
    IF v_req.patient_id <> v_uid AND v_role <> 'admin' THEN
      RAISE EXCEPTION 'UNAUTHORIZED';
    END IF;
    RETURN jsonb_build_object(
      'ok', true,
      'request_id', p_request_id,
      'status', 'cancelled',
      'idempotent', true
    );
  END IF;

  IF v_req.ambulance_id IS NOT NULL THEN
    SELECT * INTO v_amb
    FROM public.ambulances
    WHERE id = v_req.ambulance_id
    FOR UPDATE;
    v_has_amb := FOUND;
  END IF;

  IF p_next_status = 'cancelled' THEN
    IF v_req.status NOT IN ('requested', 'assigned', 'en_route', 'arrived') THEN
      RAISE EXCEPTION 'INVALID_TRANSITION';
    END IF;
    IF v_req.patient_id <> v_uid AND v_role <> 'admin' THEN
      RAISE EXCEPTION 'UNAUTHORIZED';
    END IF;
  ELSIF p_next_status IN ('en_route', 'arrived', 'in_transit', 'completed') THEN
    IF NOT (
      (v_req.status = 'assigned' AND p_next_status = 'en_route') OR
      (v_req.status = 'en_route' AND p_next_status = 'arrived') OR
      (v_req.status = 'arrived' AND p_next_status = 'in_transit') OR
      (v_req.status = 'in_transit' AND p_next_status = 'completed')
    ) THEN
      RAISE EXCEPTION 'INVALID_TRANSITION';
    END IF;

    IF v_role <> 'admin' AND (NOT v_has_amb OR v_amb.driver_id IS NULL OR v_amb.driver_id <> v_uid) THEN
      RAISE EXCEPTION 'UNAUTHORIZED';
    END IF;
  ELSE
    RAISE EXCEPTION 'INVALID_TRANSITION';
  END IF;

  UPDATE public.emergency_requests
  SET
    status = p_next_status,
    en_route_at = CASE WHEN p_next_status = 'en_route' THEN now() ELSE en_route_at END,
    arrived_at = CASE WHEN p_next_status = 'arrived' THEN now() ELSE arrived_at END,
    in_transit_at = CASE WHEN p_next_status = 'in_transit' THEN now() ELSE in_transit_at END,
    completed_at = CASE WHEN p_next_status = 'completed' THEN now() ELSE completed_at END,
    cancelled_at = CASE WHEN p_next_status = 'cancelled' THEN now() ELSE cancelled_at END
  WHERE id = p_request_id;

  -- Clear finished pickup simulation route so step_simulated_trip builds the hospital route
  IF p_next_status = 'in_transit' AND v_req.is_simulated = true THEN
    DELETE FROM public.simulation_trips
    WHERE request_id = p_request_id;
  END IF;

  IF p_next_status = 'cancelled' THEN
    FOR v_pending_offer IN
      SELECT id, ambulance_id
      FROM public.dispatch_offers
      WHERE request_id = p_request_id
        AND status = 'pending'
      FOR UPDATE
    LOOP
      UPDATE public.dispatch_offers
      SET status = 'cancelled', responded_at = now(), reason = 'PATIENT_CANCELLED'
      WHERE id = v_pending_offer.id;

      INSERT INTO public.dispatch_offer_events (offer_id, request_id, ambulance_id, event_type, actor_id, reason)
      VALUES (v_pending_offer.id, p_request_id, v_pending_offer.ambulance_id, 'cancelled', v_uid, 'PATIENT_CANCELLED');
    END LOOP;
  END IF;

  IF v_has_amb THEN
    IF p_next_status IN ('completed', 'cancelled') THEN
      v_new_amb_status := CASE
        WHEN v_amb.driver_availability = 'online' OR v_amb.is_simulated = true THEN 'available'
        ELSE 'offline'
      END;
    ELSE
      v_new_amb_status := p_next_status;
    END IF;

    UPDATE public.ambulances
    SET
      status = v_new_amb_status,
      lat = CASE
        WHEN p_next_status IN ('completed', 'cancelled') AND is_simulated = true AND vehicle_number = 'RN-AMB-01' THEN 18.4555
        WHEN p_next_status IN ('completed', 'cancelled') AND is_simulated = true AND vehicle_number = 'RN-AMB-02' THEN 18.4722
        ELSE lat
      END,
      lng = CASE
        WHEN p_next_status IN ('completed', 'cancelled') AND is_simulated = true AND vehicle_number = 'RN-AMB-01' THEN 73.9329
        WHEN p_next_status IN ('completed', 'cancelled') AND is_simulated = true AND vehicle_number = 'RN-AMB-02' THEN 73.9358
        ELSE lng
      END,
      location = CASE
        WHEN p_next_status IN ('completed', 'cancelled') AND is_simulated = true AND vehicle_number = 'RN-AMB-01'
          THEN extensions.ST_SetSRID(extensions.ST_MakePoint(73.9329, 18.4555), 4326)::extensions.geography
        WHEN p_next_status IN ('completed', 'cancelled') AND is_simulated = true AND vehicle_number = 'RN-AMB-02'
          THEN extensions.ST_SetSRID(extensions.ST_MakePoint(73.9358, 18.4722), 4326)::extensions.geography
        ELSE location
      END,
      last_location_at = CASE
        WHEN p_next_status IN ('completed', 'cancelled') AND is_simulated = true AND vehicle_number IN ('RN-AMB-01', 'RN-AMB-02')
          THEN now()
        ELSE last_location_at
      END
    WHERE id = v_amb.id;
  END IF;

  RETURN jsonb_build_object(
    'ok', true,
    'request_id', p_request_id,
    'status', p_next_status
  );
END;
$$;

REVOKE ALL ON FUNCTION public.advance_trip_status(UUID, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.advance_trip_status(UUID, TEXT) TO authenticated;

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

REVOKE ALL ON FUNCTION public.step_simulated_trip(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.step_simulated_trip(UUID) TO authenticated;
