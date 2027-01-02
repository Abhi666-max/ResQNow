-- Migration 0035: Allow patient/admin cancellation when request status is 'arrived'
-- Preserves all 0034 fixes:
--   - NO references to non-existent public.ambulances.updated_at
--   - v_has_amb BOOLEAN guard (safe when ambulance_id IS NULL)
--   - idempotent cancellation & pending dispatch_offers cancellation
--   - automatic simulated ambulance reset to base chowk on completed/cancelled:
--       RN-AMB-01 -> Handewadi Chowk (18.4555, 73.9329)
--       RN-AMB-02 -> JSPM Chowk      (18.4722, 73.9358)
--   - strict forward lifecycle: assigned -> en_route -> arrived -> in_transit -> completed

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
