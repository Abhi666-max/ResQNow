-- Phase 30-F: Align _offer_next_eligible_ambulance fallback with driver_id & stroke/breathing suitability
-- Preserves exact signature, return structure, lock order, security settings, and permissions from 0013.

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
