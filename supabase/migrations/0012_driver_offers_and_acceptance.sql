-- 0012_driver_offers_and_acceptance.sql
-- ResQNow Phase 7A: Driver Offers & Acceptance Database Layer
-- Additive migration: adds dispatch_offers, dispatch_offer_events,
-- accept_dispatch_offer, reject_or_expire_dispatch_offer, and updates
-- create_and_dispatch_request, advance_trip_status, and set_driver_availability.

-- 1. dispatch_offers table
CREATE TABLE IF NOT EXISTS public.dispatch_offers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  request_id UUID NOT NULL REFERENCES public.emergency_requests(id) ON DELETE CASCADE,
  ambulance_id UUID NOT NULL REFERENCES public.ambulances(id) ON DELETE CASCADE,
  status TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'accepted', 'rejected', 'expired', 'cancelled')),
  offered_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at TIMESTAMPTZ NOT NULL DEFAULT (now() + interval '20 seconds'),
  responded_at TIMESTAMPTZ,
  reason TEXT,
  UNIQUE (request_id, ambulance_id)
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_dispatch_offers_one_pending_per_request
  ON public.dispatch_offers (request_id)
  WHERE status = 'pending';

CREATE UNIQUE INDEX IF NOT EXISTS uq_dispatch_offers_one_pending_per_ambulance
  ON public.dispatch_offers (ambulance_id)
  WHERE status = 'pending';

ALTER TABLE public.dispatch_offers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.dispatch_offers FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS dispatch_offers_select_authorized ON public.dispatch_offers;
CREATE POLICY dispatch_offers_select_authorized
  ON public.dispatch_offers
  FOR SELECT
  TO authenticated
  USING (
    public.get_my_role() = 'admin'
    OR ambulance_id IN (
      SELECT id FROM public.ambulances WHERE driver_id = auth.uid()
    )
    OR request_id IN (
      SELECT id FROM public.emergency_requests WHERE patient_id = auth.uid()
    )
  );

REVOKE ALL ON public.dispatch_offers FROM PUBLIC, anon;
GRANT SELECT ON public.dispatch_offers TO authenticated;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
    IF NOT EXISTS (
      SELECT 1 FROM pg_publication_tables
      WHERE pubname = 'supabase_realtime'
        AND schemaname = 'public'
        AND tablename = 'dispatch_offers'
    ) THEN
      ALTER PUBLICATION supabase_realtime ADD TABLE public.dispatch_offers;
    END IF;
  END IF;
END $$;

-- 2. Append-only dispatch_offer_events table
CREATE TABLE IF NOT EXISTS public.dispatch_offer_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  offer_id UUID NOT NULL REFERENCES public.dispatch_offers(id) ON DELETE CASCADE,
  request_id UUID NOT NULL REFERENCES public.emergency_requests(id) ON DELETE CASCADE,
  ambulance_id UUID NOT NULL REFERENCES public.ambulances(id) ON DELETE CASCADE,
  event_type TEXT NOT NULL
    CHECK (event_type IN ('offered', 'accepted', 'rejected', 'expired', 'cancelled')),
  actor_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  reason TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE public.dispatch_offer_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.dispatch_offer_events FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS dispatch_offer_events_select_authorized ON public.dispatch_offer_events;
CREATE POLICY dispatch_offer_events_select_authorized
  ON public.dispatch_offer_events
  FOR SELECT
  TO authenticated
  USING (
    public.get_my_role() = 'admin'
    OR ambulance_id IN (
      SELECT id FROM public.ambulances WHERE driver_id = auth.uid()
    )
    OR request_id IN (
      SELECT id FROM public.emergency_requests WHERE patient_id = auth.uid()
    )
  );

REVOKE ALL ON public.dispatch_offer_events FROM PUBLIC, anon;
GRANT SELECT ON public.dispatch_offer_events TO authenticated;

-- 3. Internal helper to offer the next eligible ambulance for a 'requested' trip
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
      now() + make_interval(secs => GREATEST(5, COALESCE(p_offer_ttl_seconds, 20)))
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

-- 4. Updated create_and_dispatch_request (creates 'requested' + pending offer, NO auto-accept)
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

  -- Clean up abandoned simulated 'arrived' requests from 0010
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

  v_offer_res := public._offer_next_eligible_ambulance(v_request_id, v_uid, p_prefer_simulated, 20);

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

-- 5. Atomic accept_dispatch_offer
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

  v_dist_m := ROUND(extensions.ST_Distance(v_amb.location, v_req.pickup_location))::INTEGER;

  UPDATE public.dispatch_offers
  SET status = 'accepted', responded_at = now()
  WHERE id = v_offer.id;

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

-- 6. Reliable reject_or_expire_dispatch_offer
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

-- 7. Update advance_trip_status so cancelling 'requested' also cancels pending offers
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

  IF v_req.id IS NULL THEN
    RAISE EXCEPTION 'REQUEST_NOT_FOUND';
  END IF;

  IF v_req.ambulance_id IS NOT NULL THEN
    SELECT * INTO v_amb
    FROM public.ambulances
    WHERE id = v_req.ambulance_id
    FOR UPDATE;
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

    IF v_role <> 'admin' AND (v_amb.driver_id IS NULL OR v_amb.driver_id <> v_uid) THEN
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

  IF v_amb.id IS NOT NULL THEN
    IF p_next_status IN ('completed', 'cancelled') THEN
      v_new_amb_status := CASE
        WHEN v_amb.driver_availability = 'online' OR v_amb.is_simulated = true THEN 'available'
        ELSE 'offline'
      END;
    ELSE
      v_new_amb_status := p_next_status;
    END IF;

    UPDATE public.ambulances
    SET status = v_new_amb_status
    WHERE id = v_amb.id;
  END IF;

  INSERT INTO public.request_status_logs (request_id, from_status, to_status, actor_id)
  VALUES (p_request_id, v_req.status, p_next_status, v_uid);

  RETURN jsonb_build_object(
    'success', true,
    'request_id', p_request_id,
    'status', p_next_status,
    'ambulance_status', v_new_amb_status
  );
END;
$$;

REVOKE ALL ON FUNCTION public.advance_trip_status(UUID, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.advance_trip_status(UUID, TEXT) TO authenticated;

-- 8. Update set_driver_availability so going offline expires pending offers and reassigns
CREATE OR REPLACE FUNCTION public.set_driver_availability(
  p_is_online BOOLEAN
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions, pg_temp
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_amb RECORD;
  v_new_avail TEXT := CASE WHEN p_is_online THEN 'online' ELSE 'offline' END;
  v_new_status TEXT;
  v_pending RECORD;
  v_req RECORD;
BEGIN
  IF v_uid IS NULL OR public.get_my_role() <> 'driver' THEN
    RAISE EXCEPTION 'UNAUTHORIZED';
  END IF;

  SELECT id INTO v_amb
  FROM public.ambulances
  WHERE driver_id = v_uid;

  IF v_amb.id IS NULL THEN
    RAISE EXCEPTION 'AMBULANCE_NOT_FOUND';
  END IF;

  IF NOT p_is_online THEN
    SELECT id, request_id INTO v_pending
    FROM public.dispatch_offers
    WHERE ambulance_id = v_amb.id
      AND status = 'pending'
    LIMIT 1;

    IF v_pending.request_id IS NOT NULL THEN
      SELECT * INTO v_req
      FROM public.emergency_requests
      WHERE id = v_pending.request_id
      FOR UPDATE;
    END IF;
  END IF;

  -- Canonical lock order: emergency_requests -> ambulances -> dispatch_offers
  SELECT * INTO v_amb
  FROM public.ambulances
  WHERE id = v_amb.id
  FOR UPDATE;

  v_new_status := CASE
    WHEN v_amb.status IN ('offline', 'available') THEN
      CASE WHEN p_is_online THEN 'available' ELSE 'offline' END
    ELSE v_amb.status
  END;

  UPDATE public.ambulances
  SET
    driver_availability = v_new_avail,
    status = v_new_status
  WHERE id = v_amb.id;

  IF NOT p_is_online THEN
    FOR v_pending IN
      SELECT id, request_id
      FROM public.dispatch_offers
      WHERE ambulance_id = v_amb.id
        AND status = 'pending'
      FOR UPDATE
    LOOP
      UPDATE public.dispatch_offers
      SET status = 'expired', responded_at = now(), reason = 'DRIVER_OFFLINE'
      WHERE id = v_pending.id;

      INSERT INTO public.dispatch_offer_events (offer_id, request_id, ambulance_id, event_type, actor_id, reason)
      VALUES (v_pending.id, v_pending.request_id, v_amb.id, 'expired', v_uid, 'DRIVER_OFFLINE');

      PERFORM public._offer_next_eligible_ambulance(v_pending.request_id, v_uid, COALESCE(v_req.is_simulated, true), 20);
    END LOOP;
  END IF;

  RETURN jsonb_build_object(
    'success', true,
    'driver_availability', v_new_avail,
    'ambulance_status', v_new_status
  );
END;
$$;

REVOKE ALL ON FUNCTION public.set_driver_availability(BOOLEAN) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_driver_availability(BOOLEAN) TO authenticated;
