-- 0003_dispatch_and_rpcs.sql
-- ResQNow Phase 1: Hardened SECURITY DEFINER RPCs

-- 1. create_and_dispatch_request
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
    AND extensions.ST_DWithin(a.location, v_pickup_point, 25000)
  ORDER BY (a.is_simulated = p_prefer_simulated) DESC, a.location <-> v_pickup_point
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

-- 2. advance_trip_status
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
  v_new_amb_status TEXT;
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

  IF v_req.ambulance_id IS NOT NULL THEN
    SELECT * INTO v_amb
    FROM public.ambulances
    WHERE id = v_req.ambulance_id
    FOR UPDATE;
  END IF;

  IF p_next_status = 'cancelled' THEN
    IF v_req.status NOT IN ('assigned', 'en_route') THEN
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

    IF v_role <> 'admin' AND (v_amb.driver_id IS NULL OR v_amb.driver_id <> v_uid) THEN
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

  IF v_amb.id IS NOT NULL THEN
    IF p_next_status IN ('completed', 'cancelled') THEN
      v_new_amb_status := CASE
        WHEN v_amb.driver_availability = 'online' OR v_amb.is_simulated = true THEN 'available'
        ELSE 'offline'
      END;
    ELSE
      v_new_amb_status := p_next_status;
    END IF;

    UPDATE public.ambulances
    SET status = v_new_amb_status
    WHERE id = v_amb.id;
  END IF;

  INSERT INTO public.request_status_logs (request_id, from_status, to_status, actor_id)
  VALUES (p_request_id, v_req.status, p_next_status, v_uid);

  RETURN jsonb_build_object(
    'success', true,
    'request_id', p_request_id,
    'status', p_next_status,
    'ambulance_status', v_new_amb_status
  );
END;
$$;

-- 3. reject_assigned_request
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
    AND extensions.ST_DWithin(a.location, v_req.pickup_location, 25000)
    AND a.id <> v_rejected_amb.id
  ORDER BY (a.is_simulated = v_req.is_simulated) DESC, a.location <-> v_req.pickup_location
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

-- 4. set_driver_availability
CREATE OR REPLACE FUNCTION public.set_driver_availability(
  p_is_online BOOLEAN
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions, pg_temp
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_amb RECORD;
  v_new_avail TEXT := CASE WHEN p_is_online THEN 'online' ELSE 'offline' END;
  v_new_status TEXT;
BEGIN
  IF v_uid IS NULL OR public.get_my_role() <> 'driver' THEN
    RAISE EXCEPTION 'UNAUTHORIZED';
  END IF;

  SELECT * INTO v_amb
  FROM public.ambulances
  WHERE driver_id = v_uid
  FOR UPDATE;

  IF v_amb.id IS NULL THEN
    RAISE EXCEPTION 'AMBULANCE_NOT_FOUND';
  END IF;

  v_new_status := CASE
    WHEN v_amb.status IN ('offline', 'available') THEN
      CASE WHEN p_is_online THEN 'available' ELSE 'offline' END
    ELSE v_amb.status
  END;

  UPDATE public.ambulances
  SET
    driver_availability = v_new_avail,
    status = v_new_status
  WHERE id = v_amb.id;

  RETURN jsonb_build_object(
    'success', true,
    'driver_availability', v_new_avail,
    'ambulance_status', v_new_status
  );
END;
$$;

-- 5. update_ambulance_location
CREATE OR REPLACE FUNCTION public.update_ambulance_location(
  p_ambulance_id UUID,
  p_lat DOUBLE PRECISION,
  p_lng DOUBLE PRECISION,
  p_heading DOUBLE PRECISION DEFAULT 0
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions, pg_temp
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_role TEXT;
  v_driver_id UUID;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'UNAUTHORIZED';
  END IF;

  IF p_lat IS NULL OR p_lng IS NULL OR p_lat < -90 OR p_lat > 90 OR p_lng < -180 OR p_lng > 180 THEN
    RAISE EXCEPTION 'INVALID_COORDINATES';
  END IF;

  v_role := public.get_my_role();

  SELECT driver_id INTO v_driver_id
  FROM public.ambulances
  WHERE id = p_ambulance_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'AMBULANCE_NOT_FOUND';
  END IF;

  IF v_role <> 'admin' AND (v_driver_id IS NULL OR v_driver_id <> v_uid) THEN
    RAISE EXCEPTION 'UNAUTHORIZED';
  END IF;

  UPDATE public.ambulances
  SET
    location = extensions.ST_SetSRID(extensions.ST_MakePoint(p_lng, p_lat), 4326)::extensions.GEOGRAPHY,
    lat = p_lat,
    lng = p_lng,
    heading = COALESCE(p_heading, 0),
    last_location_at = now()
  WHERE id = p_ambulance_id;

  RETURN jsonb_build_object('success', true);
END;
$$;

-- 6. get_nearby_ambulance_summary
CREATE OR REPLACE FUNCTION public.get_nearby_ambulance_summary(
  p_lat DOUBLE PRECISION,
  p_lng DOUBLE PRECISION,
  p_radius_meters INTEGER DEFAULT 25000
)
RETURNS TABLE (
  approx_lat DOUBLE PRECISION,
  approx_lng DOUBLE PRECISION,
  vehicle_type TEXT,
  is_simulated BOOLEAN,
  distance_meters INTEGER
)
LANGUAGE plpgsql
SECURITY DEFINER
STABLE
SET search_path = public, extensions, pg_temp
AS $$
DECLARE
  v_point extensions.GEOGRAPHY;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'UNAUTHORIZED';
  END IF;

  IF p_lat IS NULL OR p_lng IS NULL OR p_lat < -90 OR p_lat > 90 OR p_lng < -180 OR p_lng > 180 THEN
    RAISE EXCEPTION 'INVALID_COORDINATES';
  END IF;

  v_point := extensions.ST_SetSRID(extensions.ST_MakePoint(p_lng, p_lat), 4326)::extensions.GEOGRAPHY;

  RETURN QUERY
  SELECT
    ROUND(a.lat::numeric, 3)::DOUBLE PRECISION AS approx_lat,
    ROUND(a.lng::numeric, 3)::DOUBLE PRECISION AS approx_lng,
    a.vehicle_type,
    a.is_simulated,
    ROUND(extensions.ST_Distance(a.location, v_point))::INTEGER AS distance_meters
  FROM public.ambulances a
  WHERE a.status = 'available'
    AND a.is_active = true
    AND (a.driver_availability = 'online' OR a.is_simulated = true)
    AND extensions.ST_DWithin(a.location, v_point, LEAST(GREATEST(p_radius_meters, 1000), 50000))
  ORDER BY a.location <-> v_point
  LIMIT 25;
END;
$$;

-- 7. seed_simulated_fleet
CREATE OR REPLACE FUNCTION public.seed_simulated_fleet(
  p_center_lat DOUBLE PRECISION,
  p_center_lng DOUBLE PRECISION
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions, pg_temp
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_count INTEGER := 0;
  v_units JSONB;
  v_item JSONB;
  v_lat DOUBLE PRECISION;
  v_lng DOUBLE PRECISION;
BEGIN
  IF v_uid IS NULL OR public.get_my_role() <> 'admin' THEN
    RAISE EXCEPTION 'UNAUTHORIZED';
  END IF;

  IF p_center_lat IS NULL OR p_center_lng IS NULL OR p_center_lat < -90 OR p_center_lat > 90 OR p_center_lng < -180 OR p_center_lng > 180 THEN
    RAISE EXCEPTION 'INVALID_COORDINATES';
  END IF;

  UPDATE public.emergency_requests
  SET status = 'cancelled', cancelled_at = now()
  WHERE is_simulated = true
    AND status IN ('requested', 'assigned', 'en_route', 'arrived', 'in_transit');

  DELETE FROM public.simulation_trips;

  v_units := jsonb_build_array(
    jsonb_build_object('num', 'SIM-ALS-01', 'type', 'ALS', 'driver', 'Sim Driver Arjun', 'dlat', 0.011, 'dlng', 0.008),
    jsonb_build_object('num', 'SIM-BLS-02', 'type', 'BLS', 'driver', 'Sim Driver Priya', 'dlat', -0.015, 'dlng', 0.012),
    jsonb_build_object('num', 'SIM-ALS-03', 'type', 'ALS', 'driver', 'Sim Driver Rohan', 'dlat', 0.018, 'dlng', -0.016),
    jsonb_build_object('num', 'SIM-ICU-04', 'type', 'ICU', 'driver', 'Sim Driver Meera', 'dlat', -0.022, 'dlng', -0.019)
  );

  FOR v_item IN SELECT * FROM jsonb_array_elements(v_units) LOOP
    v_lat := p_center_lat + (v_item ->> 'dlat')::DOUBLE PRECISION;
    v_lng := p_center_lng + (v_item ->> 'dlng')::DOUBLE PRECISION;

    INSERT INTO public.ambulances (
      driver_id, vehicle_number, vehicle_type, driver_name,
      driver_availability, status, location, lat, lng, heading,
      is_simulated, is_active, last_location_at
    )
    VALUES (
      NULL,
      v_item ->> 'num',
      v_item ->> 'type',
      v_item ->> 'driver',
      'online',
      'available',
      extensions.ST_SetSRID(extensions.ST_MakePoint(v_lng, v_lat), 4326)::extensions.GEOGRAPHY,
      v_lat,
      v_lng,
      0,
      true,
      true,
      now()
    )
    ON CONFLICT (vehicle_number) DO UPDATE SET
      vehicle_type = EXCLUDED.vehicle_type,
      driver_name = EXCLUDED.driver_name,
      driver_availability = 'online',
      status = 'available',
      location = EXCLUDED.location,
      lat = EXCLUDED.lat,
      lng = EXCLUDED.lng,
      heading = 0,
      is_simulated = true,
      is_active = true,
      last_location_at = now();

    v_count := v_count + 1;
  END LOOP;

  RETURN jsonb_build_object('success', true, 'seeded_count', v_count);
END;
$$;

-- 8. init_simulated_trip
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
  v_is_service BOOLEAN := COALESCE(current_setting('request.jwt.claim.role', true), '') = 'service_role';
  v_role TEXT := public.get_my_role();
  v_req RECORD;
  v_len INTEGER;
  v_pt JSONB;
  v_lng DOUBLE PRECISION;
  v_lat DOUBLE PRECISION;
BEGIN
  IF NOT v_is_service AND v_role <> 'admin' THEN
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
  WHERE id = p_request_id;

  IF v_req.id IS NULL OR v_req.is_simulated = false OR v_req.ambulance_id IS NULL THEN
    RAISE EXCEPTION 'INVALID_SIMULATED_REQUEST';
  END IF;

  IF v_req.status NOT IN ('assigned', 'en_route') THEN
    RETURN jsonb_build_object('success', false, 'reason', 'TRIP_NOT_ACTIVE');
  END IF;

  INSERT INTO public.simulation_trips (request_id, ambulance_id, route_points, current_index, total_steps)
  VALUES (p_request_id, v_req.ambulance_id, p_route_points, 0, v_len)
  ON CONFLICT (request_id) DO NOTHING;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', false, 'reason', 'ALREADY_INITIALIZED');
  END IF;

  RETURN jsonb_build_object('success', true, 'total_steps', v_len);
END;
$$;

-- 9. step_simulated_trip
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

  IF v_req.status NOT IN ('assigned', 'en_route') THEN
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

  v_next_status := CASE
    WHEN v_next_index >= v_sim.total_steps - 1 THEN 'arrived'
    ELSE 'en_route'
  END;

  UPDATE public.ambulances
  SET
    location = extensions.ST_SetSRID(extensions.ST_MakePoint(v_lng, v_lat), 4326)::extensions.GEOGRAPHY,
    lat = v_lat,
    lng = v_lng,
    status = v_next_status,
    last_location_at = now()
  WHERE id = v_sim.ambulance_id;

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
    'status', v_next_status
  );
END;
$$;

-- Hardened EXECUTE permissions
REVOKE ALL ON FUNCTION public.create_and_dispatch_request(DOUBLE PRECISION, DOUBLE PRECISION, TEXT, TEXT, TEXT, BOOLEAN) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_and_dispatch_request(DOUBLE PRECISION, DOUBLE PRECISION, TEXT, TEXT, TEXT, BOOLEAN) TO authenticated;

REVOKE ALL ON FUNCTION public.advance_trip_status(UUID, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.advance_trip_status(UUID, TEXT) TO authenticated;

REVOKE ALL ON FUNCTION public.reject_assigned_request(UUID, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.reject_assigned_request(UUID, TEXT) TO authenticated;

REVOKE ALL ON FUNCTION public.set_driver_availability(BOOLEAN) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_driver_availability(BOOLEAN) TO authenticated;

REVOKE ALL ON FUNCTION public.update_ambulance_location(UUID, DOUBLE PRECISION, DOUBLE PRECISION, DOUBLE PRECISION) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.update_ambulance_location(UUID, DOUBLE PRECISION, DOUBLE PRECISION, DOUBLE PRECISION) TO authenticated;

REVOKE ALL ON FUNCTION public.get_nearby_ambulance_summary(DOUBLE PRECISION, DOUBLE PRECISION, INTEGER) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_nearby_ambulance_summary(DOUBLE PRECISION, DOUBLE PRECISION, INTEGER) TO authenticated;

REVOKE ALL ON FUNCTION public.seed_simulated_fleet(DOUBLE PRECISION, DOUBLE PRECISION) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.seed_simulated_fleet(DOUBLE PRECISION, DOUBLE PRECISION) TO authenticated;

REVOKE ALL ON FUNCTION public.init_simulated_trip(UUID, JSONB) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.init_simulated_trip(UUID, JSONB) TO authenticated;

REVOKE ALL ON FUNCTION public.step_simulated_trip(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.step_simulated_trip(UUID) TO authenticated;
