-- Phase 30-G: Harden accept_dispatch_offer with null-safe role and driver ownership checks
-- Preserves canonical lock order, first-accept-wins, sibling offer cancellation,
-- ambulance/request updates, return JSON structure, SECURITY DEFINER, search_path, and grants.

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
  IF v_role IS NULL OR v_role NOT IN ('driver', 'admin') THEN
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

  IF v_amb.id IS NULL OR (v_role <> 'admin' AND v_amb.driver_id IS DISTINCT FROM v_uid) THEN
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
