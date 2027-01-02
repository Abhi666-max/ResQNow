-- Phase 36: Reset simulated ambulance coordinates to base chowk when driver goes offline
-- Preserves existing reset on status -> 'available' and adds reset on driver_availability -> 'offline'.

CREATE OR REPLACE FUNCTION public.reset_simulated_ambulance_to_base()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions, pg_temp
AS $$
BEGIN
  IF NEW.is_simulated = true AND (
    (NEW.status = 'available' AND OLD.status IS DISTINCT FROM 'available')
    OR (
      NEW.driver_availability = 'offline'
      AND OLD.driver_availability IS DISTINCT FROM 'offline'
      AND NEW.status = 'available'
    )
  ) THEN
    IF NEW.vehicle_number = 'RN-AMB-01' THEN
      NEW.lat := 18.4555;
      NEW.lng := 73.9329;
      NEW.location := extensions.ST_SetSRID(extensions.ST_MakePoint(73.9329, 18.4555), 4326)::extensions.geography;
    ELSIF NEW.vehicle_number = 'RN-AMB-02' THEN
      NEW.lat := 18.4722;
      NEW.lng := 73.9358;
      NEW.location := extensions.ST_SetSRID(extensions.ST_MakePoint(73.9358, 18.4722), 4326)::extensions.geography;
    END IF;
  END IF;
  RETURN NEW;
END;
$$;
