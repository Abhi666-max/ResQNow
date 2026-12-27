-- Phase 30-B: Complete Parallel Dispatch with Atomic First-Acceptance-Wins
-- Forward migration 0022:
-- 1. Replaces _offer_parallel_eligible_ambulances with full suitability, freshness,
--    and lock-order guarantees.
-- 2. Updates create_and_dispatch_request to offer up to 2 nearest eligible ambulances in parallel.
-- 3. Updates accept_dispatch_offer to enforce ambulance availability and atomically cancel
--    competing pending offers for the same request.
-- 4. Updates reject_or_expire_dispatch_offer to wait for sibling pending offers before
--    falling back to _offer_next_eligible_ambulance / no_ambulance.

-- Allow up to 2 concurrent pending offers per request while preserving
-- uq_dispatch_offers_one_pending_per_ambulance.
DROP INDEX IF EXISTS public.uq_dispatch_offers_one_pending_per_request;

-- Remove the unused 2-arg overload from 0021 if 0021 was applied.
DROP FUNCTION IF EXISTS public._offer_parallel_eligible_ambulances(UUID, INTEGER);

CREATE OR REPLACE FUNCTION public._offer_parallel_eligible_ambulances(
  p_request_id UUID,
  p_actor_id UUID,
  p_prefer_simulated BOOLEAN DEFAULT false,
  p_offer_ttl_seconds INTEGER DEFAULT 30,
  p_limit INTEGER DEFAULT 2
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
  v_count INTEGER := 0;
  v_first_offer_id UUID := NULL;
  v_first_amb_id UUID := NULL;
  v_first_dist_m INTEGER := NULL;
  v_first_is_sim BOOLEAN := false;
BEGIN
  SELECT * INTO v_req
  FROM public.emergency_requests
  WHERE id = p_request_id
  FOR UPDATE;

  IF v_req.id IS NULL OR v_req.status <> 'requested' THEN
    RETURN jsonb_build_object('offered', false, 'offer_count', 0, 'reason', 'REQUEST_NOT_SEARCHING');
  END IF;

  FOR v_amb IN
    SELECT
      a.id,
      a.is_simulated,
      ROUND(extensions.ST_Distance(a.location, v_req.pickup_location))::INTEGER AS dist_m
    FROM public.ambulances a
    WHERE a.status = 'available'
      AND a.is_active = true
      AND a.driver_availability = 'online'
      AND a.driver_id IS NOT NULL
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
        WHEN v_req.emergency_type IN ('cardiac', 'trauma', 'stroke', 'breathing') AND a.vehicle_type IN ('ALS', 'ICU') THEN 0
        WHEN v_req.emergency_type = 'maternity' AND a.vehicle_type = 'Maternity' THEN 0
        WHEN v_req.emergency_type = 'general' THEN 0
        ELSE 1
      END ASC,
      a.location <-> v_req.pickup_location ASC
    LIMIT GREATEST(1, COALESCE(p_limit, 2))
    FOR UPDATE OF a SKIP LOCKED
  LOOP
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

    IF v_count = 0 THEN
      v_first_offer_id := v_offer_id;
      v_first_amb_id := v_amb.id;
      v_first_dist_m := v_amb.dist_m;
      v_first_is_sim := v_amb.is_simulated;
    END IF;

    v_count := v_count + 1;
  END LOOP;

  IF v_count > 0 THEN
    RETURN jsonb_build_object(
      'offered', true,
      'offer_count', v_count,
      'offer_id', v_first_offer_id,
      'ambulance_id', v_first_amb_id,
      'distance_meters', v_first_dist_m,
      'is_simulated', v_first_is_sim
    );
  ELSE
    UPDATE public.emergency_requests
    SET status = 'no_ambulance'
    WHERE id = p_request_id;

    INSERT INTO public.request_status_logs (request_id, from_status, to_status, actor_id, reason)
    VALUES (p_request_id, 'requested', 'no_ambulance', p_actor_id, 'NO_AMBULANCE_AVAILABLE');

    RETURN jsonb_build_object(
      'offered', false,
      'offer_count', 0,
      'offer_id', NULL,
      'ambulance_id', NULL,
      'reason', 'NO_AMBULANCE_AVAILABLE'
    );
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION public._offer_parallel_eligible_ambulances(UUID, UUID, BOOLEAN, INTEGER, INTEGER) FROM PUBLIC, anon, authenticated;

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

  IF p_emergency_type IS NULL OR p_emergency_type NOT IN ('cardiac', 'trauma', 'maternity', 'general', 'stroke', 'breathing') THEN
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

  v_offer_res := public._offer_parallel_eligible_ambulances(v_request_id, v_uid, p_prefer_simulated, 30, 2);

  IF (v_offer_res ->> 'offered')::BOOLEAN THEN
    RETURN jsonb_build_object(
      'success', true,
      'assigned', false,
      'request_id', v_request_id,
      'ambulance_id', NULL,
      'offer_id', (v_offer_res ->> 'offer_id')::UUID,
      'offer_count', (v_offer_res ->> 'offer_count')::INTEGER,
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
      'offer_count', 0,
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

CREATE OR REPLACE FUNCTION public.accept_dispatch_offer(
  p_offer_id UUID
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions, pg_temp
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_role TEXT;
  v_offer RECORD;
  v_req RECORD;
  v_amb RECORD;
  v_sibling RECORD;
  v_dist_m INTEGER;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'UNAUTHORIZED';
  END IF;

  v_role := public.get_my_role();
  IF v_role NOT IN ('driver', 'admin') THEN
    RAISE EXCEPTION 'FORBIDDEN_ROLE';
  END IF;

  SELECT * INTO v_offer
  FROM public.dispatch_offers
  WHERE id = p_offer_id;

  IF v_offer.id IS NULL THEN
    RAISE EXCEPTION 'OFFER_NOT_FOUND';
  END IF;

  -- Canonical lock order: emergency_requests -> ambulances -> dispatch_offers
  SELECT * INTO v_req
  FROM public.emergency_requests
  WHERE id = v_offer.request_id
  FOR UPDATE;

  SELECT * INTO v_amb
  FROM public.ambulances
  WHERE id = v_offer.ambulance_id
  FOR UPDATE;

  IF v_amb.id IS NULL OR (v_role <> 'admin' AND v_amb.driver_id <> v_uid) THEN
    RAISE EXCEPTION 'UNAUTHORIZED';
  END IF;

  SELECT * INTO v_offer
  FROM public.dispatch_offers
  WHERE id = p_offer_id
  FOR UPDATE;

  IF v_offer.status <> 'pending' THEN
    RETURN jsonb_build_object('success', false, 'accepted', false, 'reason', 'OFFER_NOT_PENDING', 'status', v_offer.status);
  END IF;

  IF v_offer.expires_at <= now() THEN
    RETURN jsonb_build_object('success', false, 'accepted', false, 'reason', 'OFFER_EXPIRED');
  END IF;

  IF v_req.id IS NULL OR v_req.status <> 'requested' THEN
    RETURN jsonb_build_object('success', false, 'accepted', false, 'reason', 'REQUEST_NO_LONGER_AVAILABLE');
  END IF;

  IF v_amb.status <> 'available' THEN
    RETURN jsonb_build_object('success', false, 'accepted', false, 'reason', 'AMBULANCE_NOT_AVAILABLE');
  END IF;

  v_dist_m := ROUND(extensions.ST_Distance(v_amb.location, v_req.pickup_location))::INTEGER;

  UPDATE public.dispatch_offers
  SET status = 'accepted', responded_at = now()
  WHERE id = v_offer.id;

  -- Atomically cancel all competing pending offers for this request
  FOR v_sibling IN
    SELECT id, ambulance_id
    FROM public.dispatch_offers
    WHERE request_id = v_req.id
      AND id <> v_offer.id
      AND status = 'pending'
    FOR UPDATE
  LOOP
    UPDATE public.dispatch_offers
    SET
      status = 'cancelled',
      responded_at = now(),
      reason = 'ANOTHER_DRIVER_ACCEPTED'
    WHERE id = v_sibling.id;

    INSERT INTO public.dispatch_offer_events (offer_id, request_id, ambulance_id, event_type, actor_id, reason)
    VALUES (v_sibling.id, v_req.id, v_sibling.ambulance_id, 'cancelled', v_uid, 'ANOTHER_DRIVER_ACCEPTED');
  END LOOP;

  UPDATE public.ambulances
  SET status = 'assigned'
  WHERE id = v_amb.id;

  UPDATE public.emergency_requests
  SET
    ambulance_id = v_amb.id,
    status = 'assigned',
    assigned_at = now(),
    distance_meters = v_dist_m,
    is_simulated = v_amb.is_simulated
  WHERE id = v_req.id;

  INSERT INTO public.request_status_logs (request_id, from_status, to_status, actor_id, reason)
  VALUES (v_req.id, 'requested', 'assigned', v_uid, 'DRIVER_ACCEPTED_OFFER');

  INSERT INTO public.dispatch_offer_events (offer_id, request_id, ambulance_id, event_type, actor_id)
  VALUES (v_offer.id, v_req.id, v_amb.id, 'accepted', v_uid);

  RETURN jsonb_build_object(
    'success', true,
    'accepted', true,
    'request_id', v_req.id,
    'ambulance_id', v_amb.id,
    'status', 'assigned',
    'distance_meters', v_dist_m
  );
END;
$$;

REVOKE ALL ON FUNCTION public.accept_dispatch_offer(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.accept_dispatch_offer(UUID) TO authenticated;

CREATE OR REPLACE FUNCTION public.reject_or_expire_dispatch_offer(
  p_offer_id UUID,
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
  v_offer RECORD;
  v_req RECORD;
  v_amb RECORD;
  v_new_offer_status TEXT;
  v_has_pending_siblings BOOLEAN := false;
  v_next_res JSONB;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'UNAUTHORIZED';
  END IF;

  v_role := public.get_my_role();

  SELECT * INTO v_offer
  FROM public.dispatch_offers
  WHERE id = p_offer_id;

  IF v_offer.id IS NULL THEN
    RAISE EXCEPTION 'OFFER_NOT_FOUND';
  END IF;

  -- Canonical lock order: emergency_requests -> ambulances -> dispatch_offers
  SELECT * INTO v_req
  FROM public.emergency_requests
  WHERE id = v_offer.request_id
  FOR UPDATE;

  SELECT * INTO v_amb
  FROM public.ambulances
  WHERE id = v_offer.ambulance_id
  FOR UPDATE;

  SELECT * INTO v_offer
  FROM public.dispatch_offers
  WHERE id = p_offer_id
  FOR UPDATE;

  IF v_offer.status <> 'pending' THEN
    RETURN jsonb_build_object('success', true, 'already_resolved', true, 'status', v_offer.status);
  END IF;

  IF v_role = 'driver' AND v_amb.driver_id = v_uid THEN
    v_new_offer_status := CASE WHEN v_offer.expires_at <= now() THEN 'expired' ELSE 'rejected' END;
  ELSIF v_role = 'admin' OR (v_req.patient_id = v_uid AND v_offer.expires_at <= now()) THEN
    v_new_offer_status := 'expired';
  ELSE
    RAISE EXCEPTION 'UNAUTHORIZED';
  END IF;

  UPDATE public.dispatch_offers
  SET
    status = v_new_offer_status,
    responded_at = now(),
    reason = COALESCE(p_reason, CASE WHEN v_new_offer_status = 'expired' THEN 'OFFER_EXPIRED' ELSE 'DRIVER_REJECTED' END)
  WHERE id = v_offer.id;

  INSERT INTO public.dispatch_offer_events (offer_id, request_id, ambulance_id, event_type, actor_id, reason)
  VALUES (v_offer.id, v_req.id, v_amb.id, v_new_offer_status, v_uid, p_reason);

  IF v_req.status <> 'requested' THEN
    RETURN jsonb_build_object(
      'success', true,
      'resolved_status', v_new_offer_status,
      'next_offer', jsonb_build_object('offered', false, 'reason', 'REQUEST_NOT_SEARCHING')
    );
  END IF;

  SELECT EXISTS (
    SELECT 1 FROM public.dispatch_offers
    WHERE request_id = v_req.id
      AND id <> v_offer.id
      AND status = 'pending'
  ) INTO v_has_pending_siblings;

  IF v_has_pending_siblings THEN
    RETURN jsonb_build_object(
      'success', true,
      'resolved_status', v_new_offer_status,
      'next_offer', jsonb_build_object('offered', true, 'pending_siblings', true)
    );
  END IF;

  v_next_res := public._offer_next_eligible_ambulance(v_req.id, v_uid, COALESCE(v_req.is_simulated, true), 20);

  RETURN jsonb_build_object(
    'success', true,
    'resolved_status', v_new_offer_status,
    'next_offer', v_next_res
  );
END;
$$;

REVOKE ALL ON FUNCTION public.reject_or_expire_dispatch_offer(UUID, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.reject_or_expire_dispatch_offer(UUID, TEXT) TO authenticated;
