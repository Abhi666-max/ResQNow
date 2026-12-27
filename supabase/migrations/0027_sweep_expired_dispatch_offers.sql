-- Phase 34: Scheduled Sweeper for Expired Dispatch Offers
-- Preserves global lock order: emergency_requests -> ambulances -> dispatch_offers

CREATE OR REPLACE FUNCTION public.sweep_expired_dispatch_offers(
  p_batch_limit INTEGER DEFAULT 25
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions, pg_temp
AS $$
DECLARE
  v_req RECORD;
  v_amb RECORD;
  v_offer RECORD;
  v_req_ids UUID[];
  v_amb_ids UUID[];
  v_fallback_res JSONB;
  v_expired_count INTEGER := 0;
  v_fallback_count INTEGER := 0;
BEGIN
  -- Non-blocking advisory lock so overlapping cron runs exit immediately
  IF NOT pg_try_advisory_xact_lock(hashtext('sweep_expired_dispatch_offers')) THEN
    RETURN jsonb_build_object('skipped', true, 'reason', 'SWEEP_ALREADY_RUNNING');
  END IF;

  SELECT COALESCE(array_agg(sub.request_id ORDER BY sub.request_id), '{}'::UUID[])
  INTO v_req_ids
  FROM (
    SELECT DISTINCT request_id
    FROM public.dispatch_offers
    WHERE status = 'pending'
      AND expires_at <= now()
    ORDER BY request_id ASC
    LIMIT GREATEST(1, COALESCE(p_batch_limit, 25))
  ) sub;

  IF cardinality(v_req_ids) = 0 THEN
    RETURN jsonb_build_object('skipped', false, 'expired_count', 0, 'fallback_count', 0);
  END IF;

  -- 1. Lock emergency_requests in deterministic id order
  FOR v_req IN
    SELECT id, status, is_simulated
    FROM public.emergency_requests
    WHERE id = ANY(v_req_ids)
    ORDER BY id ASC
    FOR UPDATE
  LOOP
    NULL;
  END LOOP;

  -- 2. Lock affected ambulances in deterministic id order
  SELECT COALESCE(array_agg(DISTINCT ambulance_id ORDER BY ambulance_id), '{}'::UUID[])
  INTO v_amb_ids
  FROM public.dispatch_offers
  WHERE request_id = ANY(v_req_ids)
    AND status = 'pending'
    AND expires_at <= now();

  FOR v_amb IN
    SELECT id
    FROM public.ambulances
    WHERE id = ANY(v_amb_ids)
    ORDER BY id ASC
    FOR UPDATE
  LOOP
    NULL;
  END LOOP;

  -- 3. Lock and expire stale pending offers
  FOR v_offer IN
    SELECT id, request_id, ambulance_id
    FROM public.dispatch_offers
    WHERE request_id = ANY(v_req_ids)
      AND status = 'pending'
      AND expires_at <= now()
    ORDER BY request_id ASC, id ASC
    FOR UPDATE
  LOOP
    UPDATE public.dispatch_offers
    SET status = 'expired',
        responded_at = now(),
        reason = 'OFFER_EXPIRED'
    WHERE id = v_offer.id;

    INSERT INTO public.dispatch_offer_events (
      offer_id, request_id, ambulance_id, event_type, actor_id, reason
    )
    VALUES (
      v_offer.id, v_offer.request_id, v_offer.ambulance_id, 'expired', NULL, 'OFFER_EXPIRED'
    );

    v_expired_count := v_expired_count + 1;
  END LOOP;

  -- 4. Trigger fallback only for requests still in 'requested' with zero pending offers
  FOR v_req IN
    SELECT id, is_simulated
    FROM public.emergency_requests
    WHERE id = ANY(v_req_ids)
      AND status = 'requested'
    ORDER BY id ASC
  LOOP
    IF NOT EXISTS (
      SELECT 1
      FROM public.dispatch_offers
      WHERE request_id = v_req.id
        AND status = 'pending'
    ) THEN
      v_fallback_res := public._offer_next_eligible_ambulance(
        v_req.id,
        NULL,
        COALESCE(v_req.is_simulated, true),
        30
      );

      IF COALESCE((v_fallback_res ->> 'offered')::BOOLEAN, false) THEN
        v_fallback_count := v_fallback_count + 1;
      END IF;
    END IF;
  END LOOP;

  RETURN jsonb_build_object(
    'skipped', false,
    'expired_count', v_expired_count,
    'fallback_count', v_fallback_count
  );
END;
$$;

-- Scheduled-only: revoke from PUBLIC, anon, and authenticated
REVOKE ALL ON FUNCTION public.sweep_expired_dispatch_offers(INTEGER) FROM PUBLIC, anon, authenticated;

-- pg_cron 30-second schedule reference (when pg_cron extension is enabled):
-- SELECT cron.schedule(
--   'sweep-expired-dispatch-offers',
--   '30 seconds',
--   $$SELECT public.sweep_expired_dispatch_offers(25);$$
-- );
