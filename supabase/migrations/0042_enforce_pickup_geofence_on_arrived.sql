-- Migration 0042: Enforce pickup geofence and GPS freshness on en_route -> arrived
--
-- Threshold rationale:
-- - Distance: 150 metres (aligned with the existing route-refresh movement threshold
--   in AGENTS.md). Blocks premature "Arrived" clicks down the road while tolerating
--   typical urban Android GPS drift (15-50 m) and compound/gate offsets.
-- - Freshness: 60 seconds (driver GPS heartbeat is throttled to >= 4 s, so 60 s
--   tolerates brief cellular drops while rejecting stale parked coordinates).
-- - Simulated/demo trips: When BOTH emergency_requests.is_simulated = true AND
--   ambulances.is_simulated = true, the demo workflow is explicitly exempted from
--   real-GPS geofence rejection so college demos continue working. Real ambulances
--   can never enter this branch.
-- - Schema note: public.ambulances does not currently store reported GPS accuracy
--   (horizontal_accuracy_m). Adding a column is out of scope for this migration, so
--   inaccurate-accuracy rejection is noted as a remaining limitation.
--
-- Concurrency: Both emergency_requests and ambulances rows are locked FOR UPDATE,
-- so concurrent/duplicate Arrived calls serialize atomically.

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
  v_distance_meters DOUBLE PRECISION;
  v_pickup_geog extensions.geography;
  v_amb_geog extensions.geography;
  c_max_pickup_distance_m CONSTANT DOUBLE PRECISION := 150.0;
  c_max_location_age INTERVAL := INTERVAL '60 seconds';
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

    -- Authoritative pickup geofence and GPS freshness check for real ambulances
    IF p_next_status = 'arrived'
       AND NOT (COALESCE(v_req.is_simulated, false) AND COALESCE(v_amb.is_simulated, false))
    THEN
      IF NOT v_has_amb
         OR v_amb.lat IS NULL OR v_amb.lng IS NULL
         OR v_req.pickup_lat IS NULL OR v_req.pickup_lng IS NULL
         OR v_amb.lat < -90 OR v_amb.lat > 90
         OR v_amb.lng < -180 OR v_amb.lng > 180
         OR v_req.pickup_lat < -90 OR v_req.pickup_lat > 90
         OR v_req.pickup_lng < -180 OR v_req.pickup_lng > 180
      THEN
        RAISE EXCEPTION 'INVALID_LOCATION: Missing or invalid ambulance or pickup GPS coordinates.';
      END IF;

      IF v_amb.last_location_at IS NULL
         OR v_amb.last_location_at < (now() - c_max_location_age)
         OR v_amb.last_location_at > (now() + INTERVAL '5 seconds')
      THEN
        RAISE EXCEPTION 'STALE_LOCATION: Ambulance GPS location is stale or has an invalid future timestamp. Refresh GPS and try again.';
      END IF;

      v_pickup_geog := extensions.ST_SetSRID(extensions.ST_MakePoint(v_req.pickup_lng, v_req.pickup_lat), 4326)::extensions.geography;
      v_amb_geog := COALESCE(
        v_amb.location,
        extensions.ST_SetSRID(extensions.ST_MakePoint(v_amb.lng, v_amb.lat), 4326)::extensions.geography
      );
      v_distance_meters := extensions.ST_Distance(v_amb_geog, v_pickup_geog);

      IF v_distance_meters > c_max_pickup_distance_m THEN
        RAISE EXCEPTION 'TOO_FAR_FROM_PICKUP: You are % m from the patient pickup (must be within % m).',
          round(v_distance_meters), round(c_max_pickup_distance_m);
      END IF;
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
