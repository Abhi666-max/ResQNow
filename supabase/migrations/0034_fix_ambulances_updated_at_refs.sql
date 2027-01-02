-- Migration 0034: Remove all invalid references to public.ambulances.updated_at
-- across advance_trip_status, cleanup_abandoned_requests, and admin_reset_simulated_ambulance.
-- Actual public.ambulances schema has last_location_at and created_at, NOT updated_at.
-- Preserves:
--   - strict lifecycle: assigned -> en_route -> arrived -> in_transit -> completed
--   - v_has_amb BOOLEAN guard (prevents unassigned v_amb RECORD error on cancellation)
--   - idempotent cancellation & pending dispatch_offers cleanup
--   - strict is_simulated = true scoping for base coordinate resets
--   - FOR UPDATE / FOR UPDATE SKIP LOCKED concurrency safety

-- 1. advance_trip_status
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
    IF v_req.status NOT IN ('requested', 'assigned', 'en_route') THEN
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

-- 2. cleanup_abandoned_requests
CREATE OR REPLACE FUNCTION public.cleanup_abandoned_requests(
  p_stale_minutes INTEGER DEFAULT 5
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions, pg_temp
AS $$
DECLARE
  v_req RECORD;
  v_expired_count INTEGER := 0;
BEGIN
  FOR v_req IN
    SELECT id, ambulance_id
    FROM public.emergency_requests
    WHERE status = 'requested'
      AND created_at < now() - make_interval(mins => GREATEST(p_stale_minutes, 1))
    FOR UPDATE SKIP LOCKED
  LOOP
    UPDATE public.emergency_requests
    SET status = 'no_ambulance', updated_at = now()
    WHERE id = v_req.id;

    UPDATE public.dispatch_offers
    SET status = 'expired', responded_at = now(), reason = 'ABANDONED_REQUEST_CLEANUP'
    WHERE request_id = v_req.id
      AND status = 'pending';

    IF v_req.ambulance_id IS NOT NULL THEN
      UPDATE public.ambulances
      SET
        status = CASE WHEN driver_availability = 'online' OR is_simulated = true THEN 'available' ELSE 'offline' END
      WHERE id = v_req.ambulance_id
        AND is_simulated = true
        AND status NOT IN ('en_route', 'arrived', 'in_transit');
    END IF;

    v_expired_count := v_expired_count + 1;
  END LOOP;

  RETURN jsonb_build_object('expired_requests', v_expired_count);
END;
$$;

REVOKE ALL ON FUNCTION public.cleanup_abandoned_requests(INTEGER) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.cleanup_abandoned_requests(INTEGER) TO authenticated;

-- 3. admin_reset_simulated_ambulance
CREATE OR REPLACE FUNCTION public.admin_reset_simulated_ambulance(
  p_ambulance_id UUID DEFAULT NULL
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
  v_reset_count INTEGER := 0;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'UNAUTHORIZED';
  END IF;

  v_role := public.get_my_role();
  IF v_role <> 'admin' THEN
    RAISE EXCEPTION 'FORBIDDEN';
  END IF;

  IF p_ambulance_id IS NOT NULL THEN
    SELECT * INTO v_amb
    FROM public.ambulances
    WHERE id = p_ambulance_id
    FOR UPDATE;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'AMBULANCE_NOT_FOUND';
    END IF;

    IF v_amb.is_simulated IS NOT TRUE THEN
      RAISE EXCEPTION 'NOT_SIMULATED_AMBULANCE';
    END IF;

    IF v_amb.status IN ('assigned', 'en_route', 'arrived', 'in_transit') OR EXISTS (
      SELECT 1
      FROM public.emergency_requests r
      WHERE r.ambulance_id = v_amb.id
        AND r.status IN ('requested', 'assigned', 'en_route', 'arrived', 'in_transit')
    ) THEN
      RAISE EXCEPTION 'ACTIVE_TRIP_IN_PROGRESS';
    END IF;

    UPDATE public.ambulances
    SET
      status = 'available',
      lat = CASE vehicle_number
        WHEN 'RN-AMB-01' THEN 18.4555
        WHEN 'RN-AMB-02' THEN 18.4722
        ELSE lat
      END,
      lng = CASE vehicle_number
        WHEN 'RN-AMB-01' THEN 73.9329
        WHEN 'RN-AMB-02' THEN 73.9358
        ELSE lng
      END,
      location = CASE vehicle_number
        WHEN 'RN-AMB-01' THEN extensions.ST_SetSRID(extensions.ST_MakePoint(73.9329, 18.4555), 4326)::extensions.geography
        WHEN 'RN-AMB-02' THEN extensions.ST_SetSRID(extensions.ST_MakePoint(73.9358, 18.4722), 4326)::extensions.geography
        ELSE location
      END,
      last_location_at = now()
    WHERE id = v_amb.id;

    v_reset_count := 1;

    INSERT INTO public.audit_logs (actor_id, action, target_type, target_id, metadata)
    VALUES (
      v_uid,
      'admin_reset_simulated_ambulance',
      'ambulance',
      v_amb.id,
      jsonb_build_object('vehicle_number', v_amb.vehicle_number)
    );
  ELSE
    UPDATE public.ambulances a
    SET
      status = 'available',
      lat = CASE a.vehicle_number
        WHEN 'RN-AMB-01' THEN 18.4555
        WHEN 'RN-AMB-02' THEN 18.4722
        ELSE a.lat
      END,
      lng = CASE a.vehicle_number
        WHEN 'RN-AMB-01' THEN 73.9329
        WHEN 'RN-AMB-02' THEN 73.9358
        ELSE a.lng
      END,
      location = CASE a.vehicle_number
        WHEN 'RN-AMB-01' THEN extensions.ST_SetSRID(extensions.ST_MakePoint(73.9329, 18.4555), 4326)::extensions.geography
        WHEN 'RN-AMB-02' THEN extensions.ST_SetSRID(extensions.ST_MakePoint(73.9358, 18.4722), 4326)::extensions.geography
        ELSE a.location
      END,
      last_location_at = now()
    WHERE a.is_simulated = true
      AND a.vehicle_number IN ('RN-AMB-01', 'RN-AMB-02')
      AND a.status NOT IN ('assigned', 'en_route', 'arrived', 'in_transit')
      AND NOT EXISTS (
        SELECT 1
        FROM public.emergency_requests r
        WHERE r.ambulance_id = a.id
          AND r.status IN ('requested', 'assigned', 'en_route', 'arrived', 'in_transit')
      );

    GET DIAGNOSTICS v_reset_count = ROW_COUNT;

    INSERT INTO public.audit_logs (actor_id, action, target_type, target_id, metadata)
    VALUES (
      v_uid,
      'admin_reset_all_idle_simulated_ambulances',
      'ambulance',
      NULL,
      jsonb_build_object('reset_count', v_reset_count)
    );
  END IF;

  RETURN jsonb_build_object('reset_count', v_reset_count);
END;
$$;

REVOKE ALL ON FUNCTION public.admin_reset_simulated_ambulance(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_reset_simulated_ambulance(UUID) TO authenticated;