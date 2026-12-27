-- Phase 33: Guard admin_retry_dispatch against active unexpired pending offers
-- Preserves global lock order: emergency_requests -> ambulances -> dispatch_offers

CREATE OR REPLACE FUNCTION public.admin_retry_dispatch(
  p_request_id UUID
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions, pg_temp
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_req RECORD;
  v_amb RECORD;
  v_expired RECORD;
  v_expired_amb_ids UUID[];
  v_res JSONB;
BEGIN
  IF v_uid IS NULL OR public.get_my_role() IS DISTINCT FROM 'admin' THEN
    RAISE EXCEPTION 'UNAUTHORIZED';
  END IF;

  -- 1. Lock emergency_requests first
  SELECT * INTO v_req
  FROM public.emergency_requests
  WHERE id = p_request_id
  FOR UPDATE;

  IF v_req.id IS NULL THEN
    RAISE EXCEPTION 'REQUEST_NOT_FOUND';
  END IF;

  IF v_req.status NOT IN ('requested', 'no_ambulance') THEN
    RAISE EXCEPTION 'INVALID_STATUS_FOR_RETRY';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM public.dispatch_offers
    WHERE request_id = p_request_id
      AND status = 'pending'
      AND expires_at > now()
  ) THEN
    RAISE EXCEPTION 'PENDING_OFFER_ALREADY_EXISTS';
  END IF;

  -- 2. Lock affected ambulances in deterministic id order BEFORE locking dispatch_offers
  SELECT COALESCE(array_agg(DISTINCT ambulance_id ORDER BY ambulance_id), '{}'::UUID[])
  INTO v_expired_amb_ids
  FROM public.dispatch_offers
  WHERE request_id = p_request_id
    AND status = 'pending'
    AND expires_at <= now();

  FOR v_amb IN
    SELECT id
    FROM public.ambulances
    WHERE id = ANY(v_expired_amb_ids)
    ORDER BY id ASC
    FOR UPDATE
  LOOP
    NULL;
  END LOOP;

  -- 3. Lock and expire stale pending offers
  FOR v_expired IN
    SELECT id, ambulance_id
    FROM public.dispatch_offers
    WHERE request_id = p_request_id
      AND status = 'pending'
      AND expires_at <= now()
    ORDER BY id ASC
    FOR UPDATE
  LOOP
    UPDATE public.dispatch_offers
    SET status = 'expired',
        responded_at = now(),
        reason = 'OFFER_EXPIRED'
    WHERE id = v_expired.id;

    INSERT INTO public.dispatch_offer_events (
      offer_id, request_id, ambulance_id, event_type, actor_id, reason
    )
    VALUES (
      v_expired.id, p_request_id, v_expired.ambulance_id, 'expired', v_uid, 'OFFER_EXPIRED'
    );
  END LOOP;

  IF v_req.status = 'no_ambulance' THEN
    UPDATE public.emergency_requests
    SET status = 'requested'
    WHERE id = p_request_id;
  END IF;

  v_res := public._offer_next_eligible_ambulance(p_request_id, v_uid, COALESCE(v_req.is_simulated, true), 30);

  INSERT INTO public.admin_audit_logs (admin_id, action, target_type, target_id, metadata)
  VALUES (v_uid, 'RETRY_DISPATCH', 'emergency_request', p_request_id::text, v_res);

  RETURN v_res;
END;
$$;

REVOKE ALL ON FUNCTION public.admin_retry_dispatch(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_retry_dispatch(UUID) TO authenticated;
