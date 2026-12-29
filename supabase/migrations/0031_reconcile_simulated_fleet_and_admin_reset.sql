-- Phase 1: Idempotent reconciliation of idle simulated ambulances + Admin reset RPCs
-- Base coordinates:
--   RN-AMB-01: Handewadi Chowk (18.4555, 73.9329)
--   RN-AMB-02: JSPM Chowk      (18.4722, 73.9358)

CREATE OR REPLACE FUNCTION public.reconcile_idle_simulated_ambulances()
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions, pg_temp
AS $$
DECLARE
  v_updated INTEGER := 0;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'UNAUTHORIZED';
  END IF;

  UPDATE public.ambulances a
  SET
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
    updated_at = now()
  WHERE a.is_simulated = true
    AND a.is_active = true
    AND a.status = 'available'
    AND a.vehicle_number IN ('RN-AMB-01', 'RN-AMB-02')
    AND NOT EXISTS (
      SELECT 1
      FROM public.emergency_requests r
      WHERE r.ambulance_id = a.id
        AND r.status IN ('requested', 'assigned', 'en_route', 'arrived', 'in_transit')
    )
    AND (
      (a.vehicle_number = 'RN-AMB-01' AND (a.lat IS DISTINCT FROM 18.4555 OR a.lng IS DISTINCT FROM 73.9329))
      OR
      (a.vehicle_number = 'RN-AMB-02' AND (a.lat IS DISTINCT FROM 18.4722 OR a.lng IS DISTINCT FROM 73.9358))
    );

  GET DIAGNOSTICS v_updated = ROW_COUNT;
  RETURN v_updated;
END;
$$;

REVOKE ALL ON FUNCTION public.reconcile_idle_simulated_ambulances() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.reconcile_idle_simulated_ambulances() TO authenticated;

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
      updated_at = now()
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
      updated_at = now()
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
