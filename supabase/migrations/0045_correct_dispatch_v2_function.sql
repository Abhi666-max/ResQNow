-- Migration 0045: Forward-only fix for public._offer_next_eligible_ambulance (Dispatch V2)
-- Remediates 4 defects introduced in 0043_dispatch_v2_radius_waves.sql:
--   1. Restores `AND a.driver_id IS NOT NULL` in ambulance eligibility.
--   2. Restores `('cardiac', 'trauma', 'stroke', 'breathing')` in ALS/ICU priority CASE.
--   3. Restores verified `public.request_status_logs` columns `(actor_id, reason)`
--      instead of `(changed_by, note)`.
--   4. Restores exact `NO_AMBULANCE_AVAILABLE` JSON return shape with
--      `'offer_id', NULL, 'ambulance_id', NULL` (no `'status'` key).
-- Preserves 3 km -> 5 km -> 10 km -> 25 km radius waves, 20-second default TTL,
-- OFFER_ALREADY_PENDING guard, FOR UPDATE / FOR UPDATE SKIP LOCKED locking,
-- SECURITY DEFINER, search_path, and existing owner/ACL privileges.

CREATE OR REPLACE FUNCTION public._offer_next_eligible_ambulance(
  p_request_id UUID,
  p_actor_id UUID,
  p_prefer_simulated BOOLEAN DEFAULT true,
  p_offer_ttl_seconds INTEGER DEFAULT 20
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
  v_radius_m INTEGER;
  c_waves CONSTANT INTEGER[] := ARRAY[3000, 5000, 10000, 25000];
BEGIN
  -- Serialize concurrent cascade calls for the same request
  SELECT * INTO v_req
  FROM public.emergency_requests
  WHERE id = p_request_id
  FOR UPDATE;

  IF v_req.id IS NULL OR v_req.status <> 'requested' THEN
    RETURN jsonb_build_object('offered', false, 'reason', 'REQUEST_NOT_SEARCHING');
  END IF;

  -- Never create a duplicate offer or mark no_ambulance while an offer is pending
  IF EXISTS (
    SELECT 1
    FROM public.dispatch_offers o
    WHERE o.request_id = p_request_id
      AND o.status = 'pending'
  ) THEN
    RETURN jsonb_build_object('offered', false, 'reason', 'OFFER_ALREADY_PENDING');
  END IF;

  -- Expand radius waves sequentially: 3 km -> 5 km -> 10 km -> 25 km
  FOREACH v_radius_m IN ARRAY c_waves LOOP
    SELECT
      a.id,
      a.is_simulated,
      ROUND(extensions.ST_Distance(a.location, v_req.pickup_location))::INTEGER AS dist_m
    INTO v_amb
    FROM public.ambulances a
    WHERE a.status = 'available'
      AND a.is_active = true
      AND a.driver_id IS NOT NULL
      AND a.driver_availability = 'online'
      AND (a.is_simulated = true OR a.last_location_at > now() - interval '60 seconds')
      AND (NOT p_prefer_simulated OR a.is_simulated = true)
      AND extensions.ST_DWithin(a.location, v_req.pickup_location, v_radius_m)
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
        now() + make_interval(secs => GREATEST(5, COALESCE(p_offer_ttl_seconds, 20)))
      )
      RETURNING id INTO v_offer_id;

      INSERT INTO public.dispatch_offer_events (
        offer_id, request_id, ambulance_id, event_type, actor_id,
        reason
      )
      VALUES (
        v_offer_id, p_request_id, v_amb.id, 'offered', p_actor_id,
        format('WAVE_%sm', v_radius_m)
      );

      RETURN jsonb_build_object(
        'offered', true,
        'offer_id', v_offer_id,
        'ambulance_id', v_amb.id,
        'is_simulated', v_amb.is_simulated,
        'distance_meters', v_amb.dist_m,
        'wave_radius_meters', v_radius_m
      );
    END IF;
  END LOOP;

  -- All waves (up to 25 km) exhausted with no remaining eligible candidates
  UPDATE public.emergency_requests
  SET status = 'no_ambulance'
  WHERE id = p_request_id;

  INSERT INTO public.request_status_logs (
    request_id, from_status, to_status, actor_id, reason
  )
  VALUES (
    p_request_id, 'requested', 'no_ambulance', p_actor_id, 'NO_AMBULANCE_AVAILABLE'
  );

  RETURN jsonb_build_object(
    'offered', false,
    'offer_id', NULL,
    'ambulance_id', NULL,
    'reason', 'NO_AMBULANCE_AVAILABLE'
  );
END;
$$;

REVOKE ALL ON FUNCTION public._offer_next_eligible_ambulance(UUID, UUID, BOOLEAN, INTEGER) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public._offer_next_eligible_ambulance(UUID, UUID, BOOLEAN, INTEGER) TO service_role;
