-- Migration 0049 (NOT executed): Allow assigned patient (or admin) to fetch
-- the assigned driver's full_name and phone for an active emergency request.
-- Fixes the RLS block where direct SELECT on public.profiles returned 0 rows
-- for patients due to profiles_select_own_or_admin.
-- Preserves all existing RLS policies; exposes zero data for other patients,
-- unassigned requests, or terminal (completed/cancelled/no_ambulance) requests.

CREATE OR REPLACE FUNCTION public.get_assigned_driver_contact(
  p_request_id UUID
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
  v_driver RECORD;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'UNAUTHORIZED';
  END IF;

  v_role := public.get_my_role();

  SELECT id, patient_id, ambulance_id, status
  INTO v_req
  FROM public.emergency_requests
  WHERE id = p_request_id;

  IF NOT FOUND THEN
    RETURN NULL;
  END IF;

  IF v_role <> 'admin' AND v_req.patient_id <> v_uid THEN
    RAISE EXCEPTION 'UNAUTHORIZED';
  END IF;

  IF v_req.ambulance_id IS NULL
     OR v_req.status NOT IN ('assigned', 'en_route', 'arrived', 'in_transit')
  THEN
    RETURN NULL;
  END IF;

  SELECT driver_id INTO v_amb
  FROM public.ambulances
  WHERE id = v_req.ambulance_id;

  IF NOT FOUND OR v_amb.driver_id IS NULL THEN
    RETURN NULL;
  END IF;

  SELECT full_name, phone INTO v_driver
  FROM public.profiles
  WHERE id = v_amb.driver_id;

  IF NOT FOUND THEN
    RETURN NULL;
  END IF;

  RETURN jsonb_build_object(
    'full_name', v_driver.full_name,
    'phone', v_driver.phone
  );
END;
$$;

REVOKE ALL ON FUNCTION public.get_assigned_driver_contact(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_assigned_driver_contact(UUID) TO authenticated;
