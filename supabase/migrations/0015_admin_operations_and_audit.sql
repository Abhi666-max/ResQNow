-- 0015_admin_operations_and_audit.sql
-- ResQNow: Admin Operations Command Center & Audit Logs
-- Additive migration: adds admin_audit_logs, admin_create_ambulance,
-- admin_assign_driver_to_ambulance, admin_create_hospital, admin_retry_dispatch.

CREATE TABLE IF NOT EXISTS public.admin_audit_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  admin_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  action TEXT NOT NULL,
  target_type TEXT NOT NULL,
  target_id TEXT,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_admin_audit_logs_created
  ON public.admin_audit_logs (created_at DESC);

ALTER TABLE public.admin_audit_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.admin_audit_logs FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS admin_audit_logs_select_admin ON public.admin_audit_logs;
CREATE POLICY admin_audit_logs_select_admin
  ON public.admin_audit_logs
  FOR SELECT
  TO authenticated
  USING (public.get_my_role() = 'admin');

DROP POLICY IF EXISTS admin_audit_logs_insert_admin ON public.admin_audit_logs;
CREATE POLICY admin_audit_logs_insert_admin
  ON public.admin_audit_logs
  FOR INSERT
  TO authenticated
  WITH CHECK (public.get_my_role() = 'admin' AND admin_id = auth.uid());

REVOKE ALL ON public.admin_audit_logs FROM PUBLIC, anon;
GRANT SELECT, INSERT ON public.admin_audit_logs TO authenticated;

CREATE OR REPLACE FUNCTION public.admin_create_ambulance(
  p_vehicle_number TEXT,
  p_vehicle_type TEXT,
  p_lat DOUBLE PRECISION,
  p_lng DOUBLE PRECISION,
  p_driver_name TEXT DEFAULT 'Unassigned',
  p_is_simulated BOOLEAN DEFAULT true
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions, pg_temp
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_id UUID;
BEGIN
  IF v_uid IS NULL OR public.get_my_role() <> 'admin' THEN
    RAISE EXCEPTION 'UNAUTHORIZED';
  END IF;

  IF p_vehicle_type NOT IN ('BLS', 'ALS', 'ICU', 'Maternity') THEN
    RAISE EXCEPTION 'INVALID_VEHICLE_TYPE';
  END IF;

  IF p_lat < -90 OR p_lat > 90 OR p_lng < -180 OR p_lng > 180 THEN
    RAISE EXCEPTION 'INVALID_COORDINATES';
  END IF;

  INSERT INTO public.ambulances (
    vehicle_number, vehicle_type, driver_name, status, driver_availability,
    is_active, is_simulated, lat, lng, location, last_location_at
  )
  VALUES (
    TRIM(p_vehicle_number), p_vehicle_type, COALESCE(NULLIF(TRIM(p_driver_name), ''), 'Unassigned'),
    'offline', 'offline', true, p_is_simulated, p_lat, p_lng,
    extensions.ST_SetSRID(extensions.ST_MakePoint(p_lng, p_lat), 4326)::extensions.GEOGRAPHY,
    now()
  )
  RETURNING id INTO v_id;

  INSERT INTO public.admin_audit_logs (admin_id, action, target_type, target_id, metadata)
  VALUES (v_uid, 'CREATE_AMBULANCE', 'ambulance', v_id::text, jsonb_build_object('vehicle_number', TRIM(p_vehicle_number), 'vehicle_type', p_vehicle_type));

  RETURN jsonb_build_object('success', true, 'ambulance_id', v_id);
END;
$$;

REVOKE ALL ON FUNCTION public.admin_create_ambulance(TEXT, TEXT, DOUBLE PRECISION, DOUBLE PRECISION, TEXT, BOOLEAN) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_create_ambulance(TEXT, TEXT, DOUBLE PRECISION, DOUBLE PRECISION, TEXT, BOOLEAN) TO authenticated;

CREATE OR REPLACE FUNCTION public.admin_assign_driver_to_ambulance(
  p_ambulance_id UUID,
  p_driver_id UUID DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions, pg_temp
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_driver_name TEXT := 'Unassigned';
BEGIN
  IF v_uid IS NULL OR public.get_my_role() <> 'admin' THEN
    RAISE EXCEPTION 'UNAUTHORIZED';
  END IF;

  IF p_driver_id IS NOT NULL THEN
    SELECT full_name INTO v_driver_name
    FROM public.profiles
    WHERE id = p_driver_id AND role = 'driver';

    IF v_driver_name IS NULL THEN
      RAISE EXCEPTION 'INVALID_DRIVER_ACCOUNT';
    END IF;

    UPDATE public.ambulances
    SET driver_id = NULL, driver_name = 'Unassigned'
    WHERE driver_id = p_driver_id AND id <> p_ambulance_id;
  END IF;

  UPDATE public.ambulances
  SET driver_id = p_driver_id, driver_name = v_driver_name
  WHERE id = p_ambulance_id;

  INSERT INTO public.admin_audit_logs (admin_id, action, target_type, target_id, metadata)
  VALUES (v_uid, 'ASSIGN_DRIVER', 'ambulance', p_ambulance_id::text, jsonb_build_object('driver_id', p_driver_id));

  RETURN jsonb_build_object('success', true, 'ambulance_id', p_ambulance_id, 'driver_id', p_driver_id);
END;
$$;

REVOKE ALL ON FUNCTION public.admin_assign_driver_to_ambulance(UUID, UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_assign_driver_to_ambulance(UUID, UUID) TO authenticated;

CREATE OR REPLACE FUNCTION public.admin_create_hospital(
  p_name TEXT,
  p_branch_address TEXT,
  p_lat DOUBLE PRECISION,
  p_lng DOUBLE PRECISION,
  p_capabilities TEXT[],
  p_verification_source TEXT DEFAULT 'Admin Entry'
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions, pg_temp
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_id UUID;
BEGIN
  IF v_uid IS NULL OR public.get_my_role() <> 'admin' THEN
    RAISE EXCEPTION 'UNAUTHORIZED';
  END IF;

  IF p_lat < -90 OR p_lat > 90 OR p_lng < -180 OR p_lng > 180 THEN
    RAISE EXCEPTION 'INVALID_COORDINATES';
  END IF;

  INSERT INTO public.hospitals (
    name, branch_address, lat, lng, location, capabilities,
    is_active, verification_source, verification_status
  )
  VALUES (
    TRIM(p_name), TRIM(p_branch_address), p_lat, p_lng,
    extensions.ST_SetSRID(extensions.ST_MakePoint(p_lng, p_lat), 4326)::extensions.GEOGRAPHY,
    COALESCE(p_capabilities, ARRAY['general']::TEXT[]),
    true, TRIM(p_verification_source), 'pending_verification'
  )
  RETURNING id INTO v_id;

  INSERT INTO public.admin_audit_logs (admin_id, action, target_type, target_id, metadata)
  VALUES (v_uid, 'CREATE_HOSPITAL', 'hospital', v_id::text, jsonb_build_object('name', TRIM(p_name)));

  RETURN jsonb_build_object('success', true, 'hospital_id', v_id);
END;
$$;

REVOKE ALL ON FUNCTION public.admin_create_hospital(TEXT, TEXT, DOUBLE PRECISION, DOUBLE PRECISION, TEXT[], TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_create_hospital(TEXT, TEXT, DOUBLE PRECISION, DOUBLE PRECISION, TEXT[], TEXT) TO authenticated;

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
  v_res JSONB;
BEGIN
  IF v_uid IS NULL OR public.get_my_role() <> 'admin' THEN
    RAISE EXCEPTION 'UNAUTHORIZED';
  END IF;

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
