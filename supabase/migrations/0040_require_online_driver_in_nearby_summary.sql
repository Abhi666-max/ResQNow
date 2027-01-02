-- Migration 0040: Require driver_availability = 'online' in get_nearby_ambulance_summary
-- Previously: AND (a.driver_availability = 'online' OR a.is_simulated = true)
-- That caused offline simulated ambulances (RN-AMB-01, RN-AMB-02) to still appear on the
-- Patient Dashboard nearby count and map markers even when their drivers were offline.
--
-- Now: ONLY ambulances with status = 'available', is_active = true, AND
-- driver_availability = 'online' are returned.
-- Active-trip tracking is unaffected because it queries the assigned emergency_request
-- and its ambulance directly by ID (not via get_nearby_ambulance_summary).

CREATE OR REPLACE FUNCTION public.get_nearby_ambulance_summary(
  p_lat DOUBLE PRECISION,
  p_lng DOUBLE PRECISION,
  p_radius_meters INTEGER DEFAULT 25000
)
RETURNS TABLE (
  approx_lat DOUBLE PRECISION,
  approx_lng DOUBLE PRECISION,
  vehicle_type TEXT,
  is_simulated BOOLEAN,
  distance_meters INTEGER
)
LANGUAGE plpgsql
SECURITY DEFINER
STABLE
SET search_path = public, extensions, pg_temp
AS $$
DECLARE
  v_point extensions.GEOGRAPHY;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'UNAUTHORIZED';
  END IF;

  IF p_lat IS NULL OR p_lng IS NULL OR p_lat < -90 OR p_lat > 90 OR p_lng < -180 OR p_lng > 180 THEN
    RAISE EXCEPTION 'INVALID_COORDINATES';
  END IF;

  v_point := extensions.ST_SetSRID(extensions.ST_MakePoint(p_lng, p_lat), 4326)::extensions.GEOGRAPHY;

  RETURN QUERY
  SELECT
    ROUND(a.lat::numeric, 3)::DOUBLE PRECISION AS approx_lat,
    ROUND(a.lng::numeric, 3)::DOUBLE PRECISION AS approx_lng,
    a.vehicle_type,
    a.is_simulated,
    ROUND(extensions.ST_Distance(a.location, v_point))::INTEGER AS distance_meters
  FROM public.ambulances a
  WHERE a.status = 'available'
    AND a.is_active = true
    AND a.driver_availability = 'online'
    AND extensions.ST_DWithin(a.location, v_point, LEAST(GREATEST(p_radius_meters, 1000), 50000))
  ORDER BY a.location <-> v_point
  LIMIT 25;
END;
$$;

REVOKE ALL ON FUNCTION public.get_nearby_ambulance_summary(DOUBLE PRECISION, DOUBLE PRECISION, INTEGER) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_nearby_ambulance_summary(DOUBLE PRECISION, DOUBLE PRECISION, INTEGER) TO authenticated;
