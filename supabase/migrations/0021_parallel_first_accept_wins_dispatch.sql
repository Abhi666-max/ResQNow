-- Phase 36: Parallel First-Accept-Wins Dispatch Offers
-- Sends simultaneous offers to all eligible active ambulances (up to 2) in the initial batch.
-- First driver to accept wins atomically; all other pending offers for that request are cancelled.

CREATE OR REPLACE FUNCTION public._offer_parallel_eligible_ambulances(
  p_request_id UUID,
  p_limit INTEGER DEFAULT 2
)
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions, pg_temp
AS $$
DECLARE
  v_req RECORD;
  v_amb RECORD;
  v_offer_id UUID;
  v_count INTEGER := 0;
  v_ttl_seconds INTEGER := 30;
BEGIN
  SELECT * INTO v_req
  FROM public.emergency_requests
  WHERE id = p_request_id
  FOR UPDATE;

  IF NOT FOUND OR v_req.status <> 'requested' THEN
    RETURN 0;
  END IF;

  FOR v_amb IN
    SELECT a.*
    FROM public.ambulances a
    WHERE a.is_active = true
      AND a.driver_availability = 'online'
      AND a.status = 'available'
      AND a.driver_id IS NOT NULL
      AND NOT EXISTS (
        SELECT 1 FROM public.dispatch_offers o
        WHERE o.request_id = p_request_id
          AND o.ambulance_id = a.id
          AND o.status IN ('pending', 'rejected', 'expired')
      )
    ORDER BY
      public.haversine_distance_meters(v_req.pickup_lat, v_req.pickup_lng, a.lat, a.lng) ASC
    LIMIT p_limit
    FOR UPDATE OF a SKIP LOCKED
  LOOP
    INSERT INTO public.dispatch_offers (
      request_id,
      ambulance_id,
      driver_id,
      status,
      expires_at
    )
    VALUES (
      p_request_id,
      v_amb.id,
      v_amb.driver_id,
      'pending',
      now() + make_interval(secs => v_ttl_seconds)
    )
    RETURNING id INTO v_offer_id;

    INSERT INTO public.dispatch_offer_events (offer_id, request_id, event_type, actor_id)
    VALUES (v_offer_id, p_request_id, 'offered', v_amb.driver_id);

    v_count := v_count + 1;
  END LOOP;

  RETURN v_count;
END;
$$;

REVOKE ALL ON FUNCTION public._offer_parallel_eligible_ambulances(UUID, INTEGER) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public._offer_parallel_eligible_ambulances(UUID, INTEGER) TO authenticated;
