-- seed_hackathon_fleet.sql
-- ResQNow Hackathon Fleet Setup: 2 Drivers + 2 Ambulances (RN-AMB-01 ALS, RN-AMB-02 BLS)
--
-- PREREQUISITES (Manual in Supabase Dashboard -> Authentication -> Users):
-- 1. Create driver1@resqnow.com and driver2@resqnow.com (never store passwords in SQL/Git).
-- 2. Coordinates: RN-AMB-01 (Handewadi Chowk: 18.4555, 73.9329),
--    RN-AMB-02 (JSPM Handewadi Road: 18.472233, 73.935759).

-- Step 1: Safely deactivate & unlink old fleet (preserves emergency_requests history)
UPDATE public.ambulances
SET
  is_active = false,
  status = 'offline',
  driver_availability = 'offline',
  driver_id = NULL
WHERE vehicle_number NOT IN ('RN-AMB-01', 'RN-AMB-02');

-- Step 2: Ensure driver1@resqnow.com and driver2@resqnow.com have role = 'driver'
UPDATE public.profiles p
SET role = 'driver'
FROM auth.users u
WHERE p.id = u.id
  AND u.email IN ('driver1@resqnow.com', 'driver2@resqnow.com');

-- Step 3: Upsert RN-AMB-01 (ALS) linked to driver1@resqnow.com
INSERT INTO public.ambulances (
  driver_id,
  vehicle_number,
  vehicle_type,
  driver_name,
  status,
  driver_availability,
  is_active,
  is_simulated,
  lat,
  lng,
  location,
  last_location_at
)
SELECT
  u.id,
  'RN-AMB-01',
  'ALS',
  COALESCE(p.full_name, 'Driver 1'),
  'offline',
  'offline',
  true,
  true,
  18.4555,
  73.9329,
  extensions.ST_SetSRID(extensions.ST_MakePoint(73.9329, 18.4555), 4326)::extensions.GEOGRAPHY,
  now()
FROM auth.users u
JOIN public.profiles p ON p.id = u.id
WHERE u.email = 'driver1@resqnow.com'
ON CONFLICT (vehicle_number) DO UPDATE
SET
  driver_id = EXCLUDED.driver_id,
  vehicle_type = 'ALS',
  driver_name = EXCLUDED.driver_name,
  is_active = true,
  is_simulated = true,
  lat = EXCLUDED.lat,
  lng = EXCLUDED.lng,
  location = EXCLUDED.location,
  last_location_at = now();

-- Step 4: Upsert RN-AMB-02 (BLS) linked to driver2@resqnow.com
INSERT INTO public.ambulances (
  driver_id,
  vehicle_number,
  vehicle_type,
  driver_name,
  status,
  driver_availability,
  is_active,
  is_simulated,
  lat,
  lng,
  location,
  last_location_at
)
SELECT
  u.id,
  'RN-AMB-02',
  'BLS',
  COALESCE(p.full_name, 'Driver 2'),
  'offline',
  'offline',
  true,
  true,
  18.472233,
  73.935759,
  extensions.ST_SetSRID(extensions.ST_MakePoint(73.935759, 18.472233), 4326)::extensions.GEOGRAPHY,
  now()
FROM auth.users u
JOIN public.profiles p ON p.id = u.id
WHERE u.email = 'driver2@resqnow.com'
ON CONFLICT (vehicle_number) DO UPDATE
SET
  driver_id = EXCLUDED.driver_id,
  vehicle_type = 'BLS',
  driver_name = EXCLUDED.driver_name,
  is_active = true,
  is_simulated = true,
  lat = EXCLUDED.lat,
  lng = EXCLUDED.lng,
  location = EXCLUDED.location,
  last_location_at = now();
