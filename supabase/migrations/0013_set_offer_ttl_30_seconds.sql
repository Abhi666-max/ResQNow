-- 0013_set_offer_ttl_30_seconds.sql
-- ResQNow: Increase driver dispatch offer TTL from 20 seconds to 30 seconds
-- Additive migration: updates column default and _offer_next_eligible_ambulance
-- default TTL to 30 seconds. Preserves all 0012 lock ordering and security rules.

ALTER TABLE public.dispatch_offers
  ALTER COLUMN expires_at SET DEFAULT (now() + interval '30 seconds');

CREATE OR REPLACE FUNCTION public._offer_next_eligible_ambulance(
  p_request_id UUID,
  p_actor_id UUID,
  p_prefer_simulated BOOLEAN DEFAULT true,
  p_offer_ttl_seconds INTEGER DEFAULT 30
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions, pg_temp
AS $$
DECLARE
  v_req RECORD;
  v_amb RECORD;
  v_offer_id UUID;
BEGIN
  SELECT * INTO v_req
  FROM public.emergency_requests
  WHERE id = p_request_id
  FOR UPDATE;

  IF v_req.id IS NULL OR v_req.status <> 'requested' THEN
    RETURN jsonb_build_object('offered', false, 'reason', 'REQUEST_NOT_SEARCHING');
  END IF;

  SELECT
    a.id,
    a.is_simulated,
    ROUND(extensions.ST_Distance(a.location, v_req.pickup_location))::INTEGER AS dist_m
  INTO v_amb
  FROM public.ambulances a
  WHERE a.status = 'available'
    AND a.is_active = true
    AND a.driver_availability = 'online'
    AND (a.is_simulated = true OR a.last_location_at > now() - interval '60 seconds')
    AND (NOT p_prefer_simulated OR a.is_simulated = true)
    AND extensions.ST_DWithin(a.location, v_req.pickup_location, 25000)
    AND NOT EXISTS (
      SELECT 1 FROM public.dispatch_offers o
      WHERE o.request_id = p_request_id AND o.ambulance_id = a.id
    )
    AND NOT EXISTS (
      SELECT 1 FROM public.dispatch_offers o
      WHERE o.ambulance_id = a.id AND o.status = 'pending'
    )
  ORDER BY
    CASE
      WHEN v_req.emergency_type IN ('cardiac', 'trauma') AND a.vehicle_type IN ('ALS', 'ICU') THEN 0
      WHEN v_req.emergency_type = 'maternity' AND a.vehicle_type = 'Maternity' THEN 0
      WHEN v_req.emergency_type = 'general' THEN 0
      ELSE 1
    END ASC,
    a.location <-> v_req.pickup_location ASC
  LIMIT 1
  FOR UPDATE SKIP LOCKED;

  IF v_amb.id IS NOT NULL THEN
    INSERT INTO public.dispatch_offers (
      request_id,
      ambulance_id,
      status,
      offered_at,
      expires_at
    )
    VALUES (
      p_request_id,
      v_amb.id,
      'pending',
      now(),
      now() + make_interval(secs => GREATEST(5, COALESCE(p_offer_ttl_seconds, 30)))
    )
    RETURNING id INTO v_offer_id;

    INSERT INTO public.dispatch_offer_events (
      offer_id, request_id, ambulance_id, event_type, actor_id
    )
    VALUES (
      v_offer_id, p_request_id, v_amb.id, 'offered', p_actor_id
    );

    RETURN jsonb_build_object(
      'offered', true,
      'offer_id', v_offer_id,
      'ambulance_id', v_amb.id,
      'distance_meters', v_amb.dist_m,
      'is_simulated', v_amb.is_simulated
    );
  ELSE
    UPDATE public.emergency_requests
    SET status = 'no_ambulance'
    WHERE id = p_request_id;

    INSERT INTO public.request_status_logs (request_id, from_status, to_status, actor_id, reason)
    VALUES (p_request_id, 'requested', 'no_ambulance', p_actor_id, 'NO_AMBULANCE_AVAILABLE');

    RETURN jsonb_build_object(
      'offered', false,
      'offer_id', NULL,
      'ambulance_id', NULL,
      'reason', 'NO_AMBULANCE_AVAILABLE'
    );
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION public._offer_next_eligible_ambulance(UUID, UUID, BOOLEAN, INTEGER) FROM PUBLIC, anon, authenticated;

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
  v_abandoned RECORD;
  v_offer_res JSONB;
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

  FOR v_abandoned IN
    SELECT id, ambulance_id
    FROM public.emergency_requests
    WHERE patient_id = v_uid
      AND status = 'arrived'
      AND is_simulated = true
    FOR UPDATE
  LOOP
    UPDATE public.emergency_requests
    SET status = 'cancelled', cancelled_at = now()
    WHERE id = v_abandoned.id;

    INSERT INTO public.request_status_logs (request_id, from_status, to_status, actor_id, reason)
    VALUES (v_abandoned.id, 'arrived', 'cancelled', v_uid, 'ABANDONED_ON_NEW_SOS');

    IF v_abandoned.ambulance_id IS NOT NULL THEN
      UPDATE public.ambulances a
      SET status = 'available'
      WHERE a.id = v_abandoned.ambulance_id
        AND a.is_simulated = true
        AND a.status = 'arrived'
        AND NOT EXISTS (
          SELECT 1 FROM public.emergency_requests r
          WHERE r.ambulance_id = a.id
            AND r.id <> v_abandoned.id
            AND r.status IN ('requested', 'assigned', 'en_route', 'arrived', 'in_transit')
        );
    END IF;
  END LOOP;

  v_pickup_point := extensions.ST_SetSRID(extensions.ST_MakePoint(p_lng, p_lat), 4326)::extensions.GEOGRAPHY;

  INSERT INTO public.emergency_requests (
    patient_id, status, emergency_type, notes, pickup_location, pickup_lat, pickup_lng, pickup_address, is_simulated
  )
  VALUES (
    v_uid, 'requested', p_emergency_type, p_notes, v_pickup_point, p_lat, p_lng, p_pickup_address, p_prefer_simulated
  )
  RETURNING id INTO v_request_id;

  v_offer_res := public._offer_next_eligible_ambulance(v_request_id, v_uid, p_prefer_simulated, 30);

  IF (v_offer_res ->> 'offered')::BOOLEAN THEN
    RETURN jsonb_build_object(
      'success', true,
      'assigned', false,
      'request_id', v_request_id,
      'ambulance_id', NULL,
      'offer_id', (v_offer_res ->> 'offer_id')::UUID,
      'status', 'requested',
      'distance_meters', (v_offer_res ->> 'distance_meters')::INTEGER,
      'is_simulated', (v_offer_res ->> 'is_simulated')::BOOLEAN,
      'reason', NULL
    );
  ELSE
    RETURN jsonb_build_object(
      'success', true,
      'assigned', false,
      'request_id', v_request_id,
      'ambulance_id', NULL,
      'offer_id', NULL,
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
