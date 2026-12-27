-- Phase 32: Admin CRUD & Geo Hardening + Active-Status Guard on Offer Acceptance

CREATE OR REPLACE FUNCTION public.admin_update_ambulance(
  p_ambulance_id UUID,
  p_vehicle_number TEXT,
  p_vehicle_type TEXT,
  p_lat DOUBLE PRECISION,
  p_lng DOUBLE PRECISION
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions, pg_temp
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_role TEXT;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'UNAUTHORIZED';
  END IF;

  v_role := public.get_my_role();
  IF v_role IS NULL OR v_role <> 'admin' THEN
    RAISE EXCEPTION 'UNAUTHORIZED';
  END IF;

  IF p_vehicle_number IS NULL OR length(trim(p_vehicle_number)) = 0 THEN
    RAISE EXCEPTION 'INVALID_VEHICLE_NUMBER';
  END IF;

  IF p_vehicle_type IS NULL OR p_vehicle_type NOT IN ('BLS', 'ALS', 'ICU') THEN
    RAISE EXCEPTION 'INVALID_VEHICLE_TYPE';
  END IF;

  IF p_lat IS NULL OR p_lng IS NULL OR p_lat < -90 OR p_lat > 90 OR p_lng < -180 OR p_lng > 180 THEN
    RAISE EXCEPTION 'INVALID_COORDINATES';
  END IF;

  UPDATE public.ambulances
  SET vehicle_number = trim(p_vehicle_number),
      vehicle_type = p_vehicle_type,
      lat = p_lat,
      lng = p_lng,
      location = extensions.ST_SetSRID(extensions.ST_MakePoint(p_lng, p_lat), 4326)::extensions.geography
  WHERE id = p_ambulance_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'AMBULANCE_NOT_FOUND';
  END IF;

  RETURN jsonb_build_object('success', true, 'ambulance_id', p_ambulance_id);
END;
$$;

REVOKE ALL ON FUNCTION public.admin_update_ambulance(UUID, TEXT, TEXT, DOUBLE PRECISION, DOUBLE PRECISION) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_update_ambulance(UUID, TEXT, TEXT, DOUBLE PRECISION, DOUBLE PRECISION) TO authenticated;

CREATE OR REPLACE FUNCTION public.admin_update_hospital(
  p_hospital_id UUID,
  p_name TEXT,
  p_branch_address TEXT,
  p_lat DOUBLE PRECISION,
  p_lng DOUBLE PRECISION,
  p_capabilities TEXT[]
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions, pg_temp
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_role TEXT;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'UNAUTHORIZED';
  END IF;

  v_role := public.get_my_role();
  IF v_role IS NULL OR v_role <> 'admin' THEN
    RAISE EXCEPTION 'UNAUTHORIZED';
  END IF;

  IF p_name IS NULL OR length(trim(p_name)) = 0 THEN
    RAISE EXCEPTION 'INVALID_HOSPITAL_NAME';
  END IF;

  IF p_branch_address IS NULL OR length(trim(p_branch_address)) = 0 THEN
    RAISE EXCEPTION 'INVALID_BRANCH_ADDRESS';
  END IF;

  IF p_lat IS NULL OR p_lng IS NULL OR p_lat < -90 OR p_lat > 90 OR p_lng < -180 OR p_lng > 180 THEN
    RAISE EXCEPTION 'INVALID_COORDINATES';
  END IF;

  UPDATE public.hospitals
  SET name = trim(p_name),
      branch_address = trim(p_branch_address),
      lat = p_lat,
      lng = p_lng,
      location = extensions.ST_SetSRID(extensions.ST_MakePoint(p_lng, p_lat), 4326)::extensions.geography,
      capabilities = COALESCE(p_capabilities, capabilities)
  WHERE id = p_hospital_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'HOSPITAL_NOT_FOUND';
  END IF;

  RETURN jsonb_build_object('success', true, 'hospital_id', p_hospital_id);
END;
$$;

REVOKE ALL ON FUNCTION public.admin_update_hospital(UUID, TEXT, TEXT, DOUBLE PRECISION, DOUBLE PRECISION, TEXT[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_update_hospital(UUID, TEXT, TEXT, DOUBLE PRECISION, DOUBLE PRECISION, TEXT[]) TO authenticated;

CREATE OR REPLACE FUNCTION public.admin_set_ambulance_active(
  p_ambulance_id UUID,
  p_is_active BOOLEAN
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions, pg_temp
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_role TEXT;
  v_amb RECORD;
  v_req RECORD;
  v_offer RECORD;
  v_affected_req_ids UUID[];
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'UNAUTHORIZED';
  END IF;

  v_role := public.get_my_role();
  IF v_role IS NULL OR v_role <> 'admin' THEN
    RAISE EXCEPTION 'UNAUTHORIZED';
  END IF;

  IF p_is_active IS NULL THEN
    RAISE EXCEPTION 'INVALID_ACTIVE_FLAG';
  END IF;

  -- Canonical lock order: emergency_requests (ordered by id) -> ambulances -> dispatch_offers
  IF NOT p_is_active THEN
    SELECT COALESCE(array_agg(DISTINCT request_id ORDER BY request_id), '{}'::UUID[])
    INTO v_affected_req_ids
    FROM public.dispatch_offers
    WHERE ambulance_id = p_ambulance_id
      AND status = 'pending';

    FOR v_req IN
      SELECT id, status, is_simulated
      FROM public.emergency_requests
      WHERE id = ANY(v_affected_req_ids)
      ORDER BY id ASC
      FOR UPDATE
    LOOP
      NULL;
    END LOOP;
  END IF;

  SELECT * INTO v_amb
  FROM public.ambulances
  WHERE id = p_ambulance_id
  FOR UPDATE;

  IF v_amb.id IS NULL THEN
    RAISE EXCEPTION 'AMBULANCE_NOT_FOUND';
  END IF;

  IF NOT p_is_active AND v_amb.status IN ('assigned', 'en_route', 'arrived', 'in_transit') THEN
    RAISE EXCEPTION 'AMBULANCE_IN_ACTIVE_TRIP';
  END IF;

  IF NOT p_is_active AND EXISTS (
    SELECT 1
    FROM public.dispatch_offers
    WHERE ambulance_id = p_ambulance_id
      AND status = 'pending'
      AND NOT (request_id = ANY(v_affected_req_ids))
  ) THEN
    RAISE EXCEPTION 'CONCURRENT_OFFER_DETECTED' USING ERRCODE = '40001';
  END IF;

  UPDATE public.ambulances
  SET is_active = p_is_active
  WHERE id = p_ambulance_id;

  IF NOT p_is_active THEN
    FOR v_offer IN
      SELECT id, request_id
      FROM public.dispatch_offers
      WHERE ambulance_id = p_ambulance_id
        AND status = 'pending'
      ORDER BY request_id ASC, id ASC
      FOR UPDATE
    LOOP
      UPDATE public.dispatch_offers
      SET status = 'cancelled',
          responded_at = now(),
          reason = 'AMBULANCE_DEACTIVATED'
      WHERE id = v_offer.id;

      INSERT INTO public.dispatch_offer_events (
        offer_id, request_id, ambulance_id, event_type, actor_id, reason
      )
      VALUES (
        v_offer.id, v_offer.request_id, p_ambulance_id, 'cancelled', v_uid, 'AMBULANCE_DEACTIVATED'
      );
    END LOOP;

    FOR v_req IN
      SELECT id, status, is_simulated
      FROM public.emergency_requests
      WHERE id = ANY(v_affected_req_ids)
        AND status = 'requested'
      ORDER BY id ASC
    LOOP
      IF NOT EXISTS (
        SELECT 1 FROM public.dispatch_offers
        WHERE request_id = v_req.id
          AND status = 'pending'
      ) THEN
        PERFORM public._offer_next_eligible_ambulance(
          v_req.id,
          v_uid,
          COALESCE(v_req.is_simulated, true),
          20
        );
      END IF;
    END LOOP;
  END IF;

  RETURN jsonb_build_object('success', true, 'ambulance_id', p_ambulance_id, 'is_active', p_is_active);
END;
$$;

REVOKE ALL ON FUNCTION public.admin_set_ambulance_active(UUID, BOOLEAN) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_set_ambulance_active(UUID, BOOLEAN) TO authenticated;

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

  IF v_amb.is_active IS NOT TRUE THEN
    UPDATE public.dispatch_offers
    SET status = 'cancelled',
        responded_at = now(),
        reason = 'AMBULANCE_DEACTIVATED'
    WHERE id = v_offer.id;

    INSERT INTO public.dispatch_offer_events (
      offer_id, request_id, ambulance_id, event_type, actor_id, reason
    )
    VALUES (
      v_offer.id, v_req.id, v_amb.id, 'cancelled', v_uid, 'AMBULANCE_DEACTIVATED'
    );

    IF v_req.status = 'requested' AND NOT EXISTS (
      SELECT 1 FROM public.dispatch_offers
      WHERE request_id = v_req.id
        AND id <> v_offer.id
        AND status = 'pending'
    ) THEN
      PERFORM public._offer_next_eligible_ambulance(
        v_req.id,
        v_uid,
        COALESCE(v_req.is_simulated, true),
        20
      );
    END IF;

    RETURN jsonb_build_object(
      'success', false,
      'accepted', false,
      'reason', 'AMBULANCE_INACTIVE'
    );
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
