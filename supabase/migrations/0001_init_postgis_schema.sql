-- 0001_init_postgis_schema.sql
-- ResQNow Phase 1: Extensions, Tables, Spatial & Partial Unique Indexes, Triggers

CREATE SCHEMA IF NOT EXISTS extensions;
CREATE EXTENSION IF NOT EXISTS postgis WITH SCHEMA extensions;
CREATE EXTENSION IF NOT EXISTS pgcrypto WITH SCHEMA extensions;

-- 1. Profiles
CREATE TABLE public.profiles (
  id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  role TEXT NOT NULL CHECK (role IN ('patient', 'driver', 'admin')) DEFAULT 'patient',
  full_name TEXT NOT NULL DEFAULT 'ResQNow User',
  phone TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 2. Ambulances
CREATE TABLE public.ambulances (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  driver_id UUID UNIQUE REFERENCES public.profiles(id) ON DELETE SET NULL,
  vehicle_number TEXT NOT NULL UNIQUE,
  vehicle_type TEXT NOT NULL CHECK (vehicle_type IN ('BLS', 'ALS', 'ICU')) DEFAULT 'ALS',
  driver_name TEXT NOT NULL,
  driver_availability TEXT NOT NULL CHECK (driver_availability IN ('online', 'offline')) DEFAULT 'offline',
  status TEXT NOT NULL CHECK (status IN ('offline', 'available', 'assigned', 'en_route', 'arrived', 'in_transit')) DEFAULT 'offline',
  location extensions.GEOGRAPHY(POINT, 4326) NOT NULL,
  lat DOUBLE PRECISION NOT NULL,
  lng DOUBLE PRECISION NOT NULL,
  heading DOUBLE PRECISION NOT NULL DEFAULT 0,
  is_simulated BOOLEAN NOT NULL DEFAULT false,
  is_active BOOLEAN NOT NULL DEFAULT true,
  last_location_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 3. Emergency Requests
CREATE TABLE public.emergency_requests (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  patient_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  ambulance_id UUID REFERENCES public.ambulances(id) ON DELETE SET NULL,
  status TEXT NOT NULL CHECK (
    status IN ('requested', 'assigned', 'en_route', 'arrived', 'in_transit', 'completed', 'cancelled', 'no_ambulance')
  ) DEFAULT 'requested',
  emergency_type TEXT NOT NULL CHECK (emergency_type IN ('cardiac', 'trauma', 'maternity', 'general')) DEFAULT 'general',
  notes TEXT,
  pickup_location extensions.GEOGRAPHY(POINT, 4326) NOT NULL,
  pickup_lat DOUBLE PRECISION NOT NULL,
  pickup_lng DOUBLE PRECISION NOT NULL,
  pickup_address TEXT,
  initial_eta_seconds INTEGER,
  current_eta_seconds INTEGER,
  distance_meters INTEGER,
  is_simulated BOOLEAN NOT NULL DEFAULT false,
  requested_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  assigned_at TIMESTAMPTZ,
  en_route_at TIMESTAMPTZ,
  arrived_at TIMESTAMPTZ,
  in_transit_at TIMESTAMPTZ,
  completed_at TIMESTAMPTZ,
  cancelled_at TIMESTAMPTZ
);

-- 4. Request Status Logs (Immutable Audit Trail)
CREATE TABLE public.request_status_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  request_id UUID NOT NULL REFERENCES public.emergency_requests(id) ON DELETE CASCADE,
  from_status TEXT,
  to_status TEXT NOT NULL,
  actor_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  reason TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 5. Simulation Trips (Waypoint State for Admin-Independent Demo)
CREATE TABLE public.simulation_trips (
  request_id UUID PRIMARY KEY REFERENCES public.emergency_requests(id) ON DELETE CASCADE,
  ambulance_id UUID NOT NULL REFERENCES public.ambulances(id) ON DELETE CASCADE,
  route_points JSONB NOT NULL,
  current_index INTEGER NOT NULL DEFAULT 0,
  total_steps INTEGER NOT NULL,
  is_paused BOOLEAN NOT NULL DEFAULT false,
  last_stepped_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Spatial & Performance Indexes
CREATE INDEX idx_ambulances_location_gist
  ON public.ambulances USING GIST (location);

CREATE INDEX idx_ambulances_available
  ON public.ambulances (status, is_active, driver_availability, is_simulated)
  WHERE status = 'available' AND is_active = true;

-- Partial UNIQUE Index: prevents duplicate concurrent active bookings per patient
CREATE UNIQUE INDEX uq_requests_patient_active
  ON public.emergency_requests (patient_id)
  WHERE status IN (
    'requested',
    'assigned',
    'en_route',
    'arrived',
    'in_transit'
  );

CREATE INDEX idx_requests_ambulance_active
  ON public.emergency_requests (ambulance_id, status)
  WHERE status IN ('assigned', 'en_route', 'arrived', 'in_transit');

-- Trigger: Force new sign-ups to role = 'patient' (ignoring client metadata)
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  INSERT INTO public.profiles (id, role, full_name, phone)
  VALUES (
    NEW.id,
    'patient',
    COALESCE(NULLIF(trim(NEW.raw_user_meta_data ->> 'full_name'), ''), 'ResQNow User'),
    NULLIF(trim(NEW.raw_user_meta_data ->> 'phone'), '')
  )
  ON CONFLICT (id) DO NOTHING;
  RETURN NEW;
END;
$$;

CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW
  EXECUTE FUNCTION public.handle_new_user();

-- Trigger: Role-immutability safeguard on profiles
CREATE OR REPLACE FUNCTION public.prevent_profile_role_change()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF NEW.role IS DISTINCT FROM OLD.role THEN
    IF current_user NOT IN ('postgres', 'supabase_admin')
       AND COALESCE(current_setting('request.jwt.claim.role', true), '') <> 'service_role' THEN
      RAISE EXCEPTION 'ROLE_CHANGE_FORBIDDEN: profile role cannot be modified by clients';
    END IF;
  END IF;
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_prevent_profile_role_change
  BEFORE UPDATE ON public.profiles
  FOR EACH ROW
  EXECUTE FUNCTION public.prevent_profile_role_change();
