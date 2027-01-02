-- Migration 0038: Configure the two verified nearby Hadapsar hospital destinations
-- Soft-deactivates (is_active = false) other hospital rows so existing foreign-key references
-- in emergency_requests are preserved without deleting any records.
-- Uses exact public.hospitals schema from 0009_hospitals_and_matching.sql.

-- 1. Disable all other hospitals from selection
UPDATE public.hospitals
SET is_active = false
WHERE name NOT IN (
  'Ekanshi Multispeciality Hospital',
  'Sahyadri Super Speciality Hospital, Hadapsar'
);

-- 2. Upsert Ekanshi Multispeciality Hospital (JSPM Chowk, Handewadi Road, Hadapsar, Pune)
INSERT INTO public.hospitals (
  name,
  branch_address,
  lat,
  lng,
  location,
  capabilities,
  is_active,
  verification_source,
  verification_status,
  verified_at
)
SELECT
  'Ekanshi Multispeciality Hospital',
  'Orchard Avenue, JSPM Chowk, Handewadi Road, Hadapsar, Pune, Maharashtra 411028',
  18.4740,
  73.9370,
  extensions.ST_SetSRID(extensions.ST_MakePoint(73.9370, 18.4740), 4326)::extensions.geography,
  ARRAY['general', 'cardiac', 'trauma', 'maternity', 'stroke', 'breathing'],
  true,
  'Public directory & geocoding (Handewadi Road / JSPM Chowk, Hadapsar)',
  'verified',
  now()
WHERE NOT EXISTS (
  SELECT 1 FROM public.hospitals WHERE name = 'Ekanshi Multispeciality Hospital'
);

UPDATE public.hospitals
SET
  branch_address = 'Orchard Avenue, JSPM Chowk, Handewadi Road, Hadapsar, Pune, Maharashtra 411028',
  lat = 18.4740,
  lng = 73.9370,
  location = extensions.ST_SetSRID(extensions.ST_MakePoint(73.9370, 18.4740), 4326)::extensions.geography,
  capabilities = ARRAY['general', 'cardiac', 'trauma', 'maternity', 'stroke', 'breathing'],
  is_active = true,
  verification_status = 'verified',
  verified_at = now()
WHERE name = 'Ekanshi Multispeciality Hospital';

-- 3. Upsert Sahyadri Super Speciality Hospital, Hadapsar (Bhosale Garden Road, Hadapsar, Pune)
INSERT INTO public.hospitals (
  name,
  branch_address,
  lat,
  lng,
  location,
  capabilities,
  is_active,
  verification_source,
  verification_status,
  verified_at
)
SELECT
  'Sahyadri Super Speciality Hospital, Hadapsar',
  'Bhosale Garden Road, Bhosale Nagar, Hadapsar, Pune, Maharashtra 411028',
  18.5022,
  73.9303,
  extensions.ST_SetSRID(extensions.ST_MakePoint(73.9303, 18.5022), 4326)::extensions.geography,
  ARRAY['general', 'cardiac', 'trauma', 'maternity', 'stroke', 'breathing'],
  true,
  'Public directory & geocoding (Bhosale Garden Road, Hadapsar)',
  'verified',
  now()
WHERE NOT EXISTS (
  SELECT 1 FROM public.hospitals WHERE name = 'Sahyadri Super Speciality Hospital, Hadapsar'
);

UPDATE public.hospitals
SET
  branch_address = 'Bhosale Garden Road, Bhosale Nagar, Hadapsar, Pune, Maharashtra 411028',
  lat = 18.5022,
  lng = 73.9303,
  location = extensions.ST_SetSRID(extensions.ST_MakePoint(73.9303, 18.5022), 4326)::extensions.geography,
  capabilities = ARRAY['general', 'cardiac', 'trauma', 'maternity', 'stroke', 'breathing'],
  is_active = true,
  verification_status = 'verified',
  verified_at = now()
WHERE name = 'Sahyadri Super Speciality Hospital, Hadapsar';
