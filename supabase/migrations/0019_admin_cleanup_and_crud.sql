-- Phase 34: Clean operational fleet to 2 chowk units & add Admin update RPCs

-- 1. Safely disable any extra/demo ambulances beyond the 2 chowk units
-- (Preserves historical emergency_requests references without deleting rows)
UPDATE public.ambulances
SET is_active = false,
    driver_id = NULL,
    driver_availability = 'offline'
WHERE id NOT IN (
  SELECT id FROM public.ambulances
  WHERE (
    (abs(lat - 18.4555) < 0.01 AND abs(lng - 73.9329) < 0.01)
    OR (abs(lat - 18.4722) < 0.01 AND abs(lng - 73.9358) < 0.01)
  )
  ORDER BY created_at ASC
  LIMIT 2
);

-- 2. Admin Update Ambulance RPC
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
BEGIN
  IF v_uid IS NULL OR public.get_my_role() <> 'admin' THEN
    RAISE EXCEPTION 'UNAUTHORIZED';
  END IF;

  UPDATE public.ambulances
  SET vehicle_number = trim(p_vehicle_number),
      vehicle_type = p_vehicle_type,
      lat = p_lat,
      lng = p_lng
  WHERE id = p_ambulance_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'AMBULANCE_NOT_FOUND';
  END IF;

  RETURN jsonb_build_object('success', true, 'ambulance_id', p_ambulance_id);
END;
$$;

REVOKE ALL ON FUNCTION public.admin_update_ambulance(UUID, TEXT, TEXT, DOUBLE PRECISION, DOUBLE PRECISION) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_update_ambulance(UUID, TEXT, TEXT, DOUBLE PRECISION, DOUBLE PRECISION) TO authenticated;

-- 3. Admin Update Hospital RPC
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
BEGIN
  IF v_uid IS NULL OR public.get_my_role() <> 'admin' THEN
    RAISE EXCEPTION 'UNAUTHORIZED';
  END IF;

  UPDATE public.hospitals
  SET name = trim(p_name),
      branch_address = trim(p_branch_address),
      lat = p_lat,
      lng = p_lng,
      capabilities = p_capabilities
  WHERE id = p_hospital_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'HOSPITAL_NOT_FOUND';
  END IF;

  RETURN jsonb_build_object('success', true, 'hospital_id', p_hospital_id);
END;
$$;

REVOKE ALL ON FUNCTION public.admin_update_hospital(UUID, TEXT, TEXT, DOUBLE PRECISION, DOUBLE PRECISION) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_update_hospital(UUID, TEXT, TEXT, DOUBLE PRECISION, DOUBLE PRECISION) TO authenticated;

-- 4. Reset simulated chowk ambulances to their base stations when idle
UPDATE public.ambulances
SET lat = 18.4555, lng = 73.9329
WHERE vehicle_number = 'RN-AMB-01' AND is_simulated = true AND status = 'available';

UPDATE public.ambulances
SET lat = 18.4722, lng = 73.9358
WHERE vehicle_number = 'RN-AMB-02' AND is_simulated = true AND status = 'available';

CREATE OR REPLACE FUNCTION public.reset_simulated_ambulance_to_base()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions, pg_temp
AS $$
BEGIN
  IF NEW.is_simulated = true AND NEW.status = 'available' AND OLD.status <> 'available' THEN
    IF NEW.vehicle_number = 'RN-AMB-01' THEN
      NEW.lat := 18.4555;
      NEW.lng := 73.9329;
    ELSIF NEW.vehicle_number = 'RN-AMB-02' THEN
      NEW.lat := 18.4722;
      NEW.lng := 73.9358;
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_reset_simulated_ambulance_to_base ON public.ambulances;
CREATE TRIGGER trg_reset_simulated_ambulance_to_base
BEFORE UPDATE ON public.ambulances
FOR EACH ROW
EXECUTE FUNCTION public.reset_simulated_ambulance_to_base();
