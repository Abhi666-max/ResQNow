-- 0009_hospitals_and_matching.sql
-- ResQNow Phase 5B Stage 1: Real Hospital Database & Smart Hospital Selection
-- Additive migration: creates public.hospitals, adds nullable hospital_* columns
-- to public.emergency_requests, adds select_hospital_for_request, and updates
-- start_simulated_hospital_transit with strict verified capability matching.

-- 1. Hospitals table
CREATE TABLE IF NOT EXISTS public.hospitals (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  branch_address TEXT NOT NULL,
  lat DOUBLE PRECISION NOT NULL CHECK (lat >= -90 AND lat <= 90),
  lng DOUBLE PRECISION NOT NULL CHECK (lng >= -180 AND lng <= 180),
  location extensions.GEOGRAPHY(POINT, 4326) NOT NULL,
  capabilities TEXT[] NOT NULL DEFAULT '{}',
  is_active BOOLEAN NOT NULL DEFAULT true,
  verification_source TEXT NOT NULL,
  verification_status TEXT NOT NULL DEFAULT 'pending_verification'
    CHECK (verification_status IN ('verified', 'pending_verification')),
  verified_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_hospitals_location
  ON public.hospitals USING GIST (location);

CREATE INDEX IF NOT EXISTS idx_hospitals_capabilities
  ON public.hospitals USING GIN (capabilities);

ALTER TABLE public.hospitals ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.hospitals FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS hospitals_select_verified ON public.hospitals;
CREATE POLICY hospitals_select_verified
  ON public.hospitals
  FOR SELECT
  TO authenticated
  USING (is_active = true AND verification_status = 'verified');

DROP POLICY IF EXISTS hospitals_admin_write ON public.hospitals;
CREATE POLICY hospitals_admin_write
  ON public.hospitals
  FOR ALL
  TO authenticated
  USING (public.get_my_role() = 'admin')
  WITH CHECK (public.get_my_role() = 'admin');

REVOKE ALL ON public.hospitals FROM PUBLIC, anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.hospitals TO authenticated;

-- 2. Nullable hospital destination columns on emergency_requests (Phase 4 compatible)
ALTER TABLE public.emergency_requests
  ADD COLUMN IF NOT EXISTS hospital_id UUID REFERENCES public.hospitals(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS hospital_name TEXT,
  ADD COLUMN IF NOT EXISTS hospital_lat DOUBLE PRECISION,
  ADD COLUMN IF NOT EXISTS hospital_lng DOUBLE PRECISION;

-- 3. Server-side hospital selection RPC
CREATE OR REPLACE FUNCTION public.select_hospital_for_request(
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
  v_hosp RECORD;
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

  IF v_req.is_simulated = false THEN
    RAISE EXCEPTION 'INVALID_SIMULATED_REQUEST';
  END IF;

  IF v_role <> 'admin' AND v_req.patient_id <> v_uid THEN
    RAISE EXCEPTION 'UNAUTHORIZED';
  END IF;

  IF v_req.status <> 'arrived' THEN
    RETURN jsonb_build_object(
      'success', false,
      'found', false,
      'reason', 'INVALID_STATUS_FOR_HOSPITAL_SELECTION'
    );
  END IF;

  IF v_req.hospital_id IS NOT NULL THEN
    RETURN jsonb_build_object(
      'success', true,
      'found', true,
      'hospital', jsonb_build_object(
        'id', v_req.hospital_id,
        'name', v_req.hospital_name,
        'lat', v_req.hospital_lat,
        'lng', v_req.hospital_lng
      )
    );
  END IF;

  SELECT
    h.id,
    h.name,
    h.branch_address,
    h.lat,
    h.lng,
    ROUND(extensions.ST_Distance(h.location, v_req.pickup_location))::INTEGER AS distance_meters
  INTO v_hosp
  FROM public.hospitals h
  WHERE h.is_active = true
    AND h.verification_status = 'verified'
    AND h.capabilities @> ARRAY[v_req.emergency_type]
  ORDER BY h.location <-> v_req.pickup_location ASC
  LIMIT 1;

  IF v_hosp.id IS NULL THEN
    RETURN jsonb_build_object(
      'success', false,
      'found', false,
      'reason', 'no_suitable_hospital'
    );
  END IF;

  RETURN jsonb_build_object(
    'success', true,
    'found', true,
    'hospital', jsonb_build_object(
      'id', v_hosp.id,
      'name', v_hosp.name,
      'branch_address', v_hosp.branch_address,
      'lat', v_hosp.lat,
      'lng', v_hosp.lng,
      'distance_meters', v_hosp.distance_meters
    )
  );
END;
$$;

REVOKE ALL ON FUNCTION public.select_hospital_for_request(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.select_hospital_for_request(UUID) TO authenticated;

-- 4. Updated start_simulated_hospital_transit with strict hospital & route validation
DROP FUNCTION IF EXISTS public.start_simulated_hospital_transit(UUID, JSONB);

CREATE OR REPLACE FUNCTION public.start_simulated_hospital_transit(
  p_request_id UUID,
  p_hospital_id UUID,
  p_route_points JSONB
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
  v_hosp RECORD;
  v_total INTEGER;
  v_idx INTEGER;
  v_pt JSONB;
  v_pt_lng DOUBLE PRECISION;
  v_pt_lat DOUBLE PRECISION;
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

  IF v_req.is_simulated = false THEN
    RAISE EXCEPTION 'INVALID_SIMULATED_REQUEST';
  END IF;

  IF v_role <> 'admin' AND v_req.patient_id <> v_uid THEN
    RAISE EXCEPTION 'UNAUTHORIZED';
  END IF;

  IF v_req.status <> 'arrived' OR v_req.hospital_id IS NOT NULL THEN
    RETURN jsonb_build_object(
      'success', false,
      'started', false,
      'status', v_req.status,
      'reason', 'INVALID_STATUS_FOR_TRANSIT'
    );
  END IF;

  -- Re-run strict eligibility query to prevent arbitrary client-supplied hospital IDs
  SELECT h.id, h.name, h.lat, h.lng
  INTO v_hosp
  FROM public.hospitals h
  WHERE h.is_active = true
    AND h.verification_status = 'verified'
    AND h.capabilities @> ARRAY[v_req.emergency_type]
  ORDER BY h.location <-> v_req.pickup_location ASC
  LIMIT 1;

  IF v_hosp.id IS NULL OR v_hosp.id <> p_hospital_id THEN
    RAISE EXCEPTION 'INVALID_HOSPITAL_SELECTION';
  END IF;

  IF p_route_points IS NULL OR jsonb_typeof(p_route_points) <> 'array' THEN
    RAISE EXCEPTION 'INVALID_ROUTE_POINTS';
  END IF;

  v_total := jsonb_array_length(p_route_points);
  IF v_total < 2 OR v_total > 500 THEN
    RAISE EXCEPTION 'INVALID_ROUTE_LENGTH';
  END IF;

  FOR v_idx IN 0 .. (v_total - 1) LOOP
    v_pt := p_route_points -> v_idx;
    IF jsonb_typeof(v_pt) <> 'array'
       OR jsonb_array_length(v_pt) <> 2
       OR jsonb_typeof(v_pt -> 0) <> 'number'
       OR jsonb_typeof(v_pt -> 1) <> 'number' THEN
      RAISE EXCEPTION 'INVALID_ROUTE_POINT_FORMAT';
    END IF;

    v_pt_lng := (v_pt ->> 0)::DOUBLE PRECISION;
    v_pt_lat := (v_pt ->> 1)::DOUBLE PRECISION;

    IF v_pt_lng IS NULL OR v_pt_lat IS NULL
       OR v_pt_lng = 'NaN'::DOUBLE PRECISION OR v_pt_lat = 'NaN'::DOUBLE PRECISION
       OR v_pt_lng IN ('Infinity'::DOUBLE PRECISION, '-Infinity'::DOUBLE PRECISION)
       OR v_pt_lat IN ('Infinity'::DOUBLE PRECISION, '-Infinity'::DOUBLE PRECISION)
       OR v_pt_lat < -90 OR v_pt_lat > 90
       OR v_pt_lng < -180 OR v_pt_lng > 180 THEN
      RAISE EXCEPTION 'INVALID_ROUTE_COORDINATES';
    END IF;
  END LOOP;

  IF ABS(v_pt_lat - v_hosp.lat) > 0.005 OR ABS(v_pt_lng - v_hosp.lng) > 0.005 THEN
    RAISE EXCEPTION 'ROUTE_DESTINATION_MISMATCH';
  END IF;

  UPDATE public.emergency_requests
  SET
    status = 'in_transit',
    hospital_id = v_hosp.id,
    hospital_name = v_hosp.name,
    hospital_lat = v_hosp.lat,
    hospital_lng = v_hosp.lng
  WHERE id = p_request_id;

  IF v_req.ambulance_id IS NOT NULL THEN
    UPDATE public.ambulances
    SET status = 'in_transit'
    WHERE id = v_req.ambulance_id
      AND is_simulated = true;
  END IF;

  INSERT INTO public.request_status_logs (request_id, from_status, to_status, actor_id, reason)
  VALUES (p_request_id, 'arrived', 'in_transit', v_uid, 'SIMULATED_HOSPITAL_TRANSIT');

  INSERT INTO public.simulation_trips (
    request_id,
    ambulance_id,
    route_points,
    total_steps,
    current_index,
    is_paused,
    last_stepped_at
  )
  VALUES (
    p_request_id,
    v_req.ambulance_id,
    p_route_points,
    v_total,
    0,
    false,
    now() - interval '3 seconds'
  )
  ON CONFLICT (request_id) DO UPDATE
  SET
    route_points = EXCLUDED.route_points,
    total_steps = EXCLUDED.total_steps,
    current_index = 0,
    is_paused = false,
    last_stepped_at = now() - interval '3 seconds';

  RETURN jsonb_build_object(
    'success', true,
    'started', true,
    'status', 'in_transit',
    'hospital_id', v_hosp.id,
    'hospital_name', v_hosp.name,
    'total_steps', v_total
  );
END;
$$;

REVOKE ALL ON FUNCTION public.start_simulated_hospital_transit(UUID, UUID, JSONB) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.start_simulated_hospital_transit(UUID, UUID, JSONB) TO authenticated;
