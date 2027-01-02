-- Migration 0033: Safely repair stuck idle simulated ambulances (RN-AMB-01 / RN-AMB-02)
-- and strengthen reconcile_idle_simulated_ambulances() so orphaned non-available simulated
-- units with NO active emergency_requests are returned to available at base coordinates.
-- Never modifies real ambulances (is_simulated = true strictly enforced).
-- Never modifies any ambulance referenced by an active emergency request.

DO $$
DECLARE
  v_amb RECORD;
BEGIN
  FOR v_amb IN
    SELECT id, vehicle_number, is_active, status, lat, lng
    FROM public.ambulances
    WHERE is_simulated = true
      AND vehicle_number IN ('RN-AMB-01', 'RN-AMB-02')
    ORDER BY id
    FOR UPDATE SKIP LOCKED
  LOOP
    IF EXISTS (
      SELECT 1
      FROM public.emergency_requests r
      WHERE r.ambulance_id = v_amb.id
        AND r.status IN ('requested', 'assigned', 'en_route', 'arrived', 'in_transit')
    ) THEN
      CONTINUE;
    END IF;

    IF EXISTS (
      SELECT 1
      FROM public.dispatch_offers o
      WHERE o.ambulance_id = v_amb.id
        AND o.status = 'pending'
        AND o.expires_at > now()
    ) THEN
      CONTINUE;
    END IF;

    IF v_amb.is_active IS DISTINCT FROM true
      OR v_amb.status IS DISTINCT FROM 'available'
      OR (v_amb.vehicle_number = 'RN-AMB-01' AND (v_amb.lat IS DISTINCT FROM 18.4555 OR v_amb.lng IS DISTINCT FROM 73.9329))
      OR (v_amb.vehicle_number = 'RN-AMB-02' AND (v_amb.lat IS DISTINCT FROM 18.4722 OR v_amb.lng IS DISTINCT FROM 73.9358))
    THEN
      UPDATE public.ambulances
      SET
        is_active = true,
        status = 'available',
        lat = CASE v_amb.vehicle_number
          WHEN 'RN-AMB-01' THEN 18.4555
          WHEN 'RN-AMB-02' THEN 18.4722
          ELSE lat
        END,
        lng = CASE v_amb.vehicle_number
          WHEN 'RN-AMB-01' THEN 73.9329
          WHEN 'RN-AMB-02' THEN 73.9358
          ELSE lng
        END,
        location = CASE v_amb.vehicle_number
          WHEN 'RN-AMB-01' THEN extensions.ST_SetSRID(extensions.ST_MakePoint(73.9329, 18.4555), 4326)::extensions.geography
          WHEN 'RN-AMB-02' THEN extensions.ST_SetSRID(extensions.ST_MakePoint(73.9358, 18.4722), 4326)::extensions.geography
          ELSE location
        END,
        last_location_at = now()
      WHERE id = v_amb.id;
    END IF;
  END LOOP;
END;
$$;

CREATE OR REPLACE FUNCTION public.reconcile_idle_simulated_ambulances()
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions, pg_temp
AS $$
DECLARE
  v_amb RECORD;
  v_updated INTEGER := 0;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'UNAUTHORIZED';
  END IF;

  -- Lock eligible simulated ambulance rows in deterministic order.
  -- SKIP LOCKED ensures we immediately skip any unit locked by a concurrent
  -- dispatch, offer acceptance, or cancellation transaction.
  FOR v_amb IN
    SELECT id, vehicle_number, is_active, status, lat, lng
    FROM public.ambulances
    WHERE is_simulated = true
      AND vehicle_number IN ('RN-AMB-01', 'RN-AMB-02')
    ORDER BY id
    FOR UPDATE SKIP LOCKED
  LOOP
    -- Re-check active requests and unexpired pending offers while holding the row lock.
    IF EXISTS (
      SELECT 1
      FROM public.emergency_requests r
      WHERE r.ambulance_id = v_amb.id
        AND r.status IN ('requested', 'assigned', 'en_route', 'arrived', 'in_transit')
    ) THEN
      CONTINUE;
    END IF;

    IF EXISTS (
      SELECT 1
      FROM public.dispatch_offers o
      WHERE o.ambulance_id = v_amb.id
        AND o.status = 'pending'
        AND o.expires_at > now()
    ) THEN
      CONTINUE;
    END IF;

    IF v_amb.is_active IS DISTINCT FROM true
      OR v_amb.status IS DISTINCT FROM 'available'
      OR (v_amb.vehicle_number = 'RN-AMB-01' AND (v_amb.lat IS DISTINCT FROM 18.4555 OR v_amb.lng IS DISTINCT FROM 73.9329))
      OR (v_amb.vehicle_number = 'RN-AMB-02' AND (v_amb.lat IS DISTINCT FROM 18.4722 OR v_amb.lng IS DISTINCT FROM 73.9358))
    THEN
      UPDATE public.ambulances
      SET
        is_active = true,
        status = 'available',
        lat = CASE v_amb.vehicle_number
          WHEN 'RN-AMB-01' THEN 18.4555
          WHEN 'RN-AMB-02' THEN 18.4722
          ELSE lat
        END,
        lng = CASE v_amb.vehicle_number
          WHEN 'RN-AMB-01' THEN 73.9329
          WHEN 'RN-AMB-02' THEN 73.9358
          ELSE lng
        END,
        location = CASE v_amb.vehicle_number
          WHEN 'RN-AMB-01' THEN extensions.ST_SetSRID(extensions.ST_MakePoint(73.9329, 18.4555), 4326)::extensions.geography
          WHEN 'RN-AMB-02' THEN extensions.ST_SetSRID(extensions.ST_MakePoint(73.9358, 18.4722), 4326)::extensions.geography
          ELSE location
        END,
        last_location_at = now()
      WHERE id = v_amb.id;

      v_updated := v_updated + 1;
    END IF;
  END LOOP;

  RETURN v_updated;
END;
$$;

REVOKE ALL ON FUNCTION public.reconcile_idle_simulated_ambulances() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.reconcile_idle_simulated_ambulances() TO authenticated;
