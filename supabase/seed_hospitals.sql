-- seed_hospitals.sql
-- ResQNow Phase 5B: Idempotent Hospital Seed (Pending Entrance Verification)
-- Run in Supabase Dashboard -> SQL Editor AFTER 0009_hospitals_and_matching.sql.
-- Does not claim live bed availability or hospital acceptance.
-- Existing verified rows are never overwritten or downgraded (WHERE NOT EXISTS).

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
  'Noble Hospitals & Research Centre',
  '153, Magarpatta City Road, Hadapsar, Pune - 411013',
  18.504991,
  73.9272,
  extensions.ST_SetSRID(extensions.ST_MakePoint(73.9272, 18.504991), 4326)::extensions.GEOGRAPHY,
  ARRAY['general', 'trauma', 'cardiac']::TEXT[],
  true,
  'https://www.noblehrc.com/location | https://www.noblehrc.com/department/emergency-and-trauma | https://www.noblehrc.com/',
  'pending_verification',
  now()
WHERE NOT EXISTS (
  SELECT 1
  FROM public.hospitals
  WHERE name = 'Noble Hospitals & Research Centre'
    AND branch_address = '153, Magarpatta City Road, Hadapsar, Pune - 411013'
);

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
  'Jehangir Hospital',
  '32, Sassoon Road, Pune - 411001',
  18.5303448,
  73.8767266,
  extensions.ST_SetSRID(extensions.ST_MakePoint(73.8767266, 18.5303448), 4326)::extensions.GEOGRAPHY,
  ARRAY['general', 'trauma', 'cardiac', 'maternity']::TEXT[],
  true,
  'https://www.jehangirhospital.com/contact-us/ | https://www.jehangirhospital.com/emergency-and-trauma-coe/',
  'pending_verification',
  now()
WHERE NOT EXISTS (
  SELECT 1
  FROM public.hospitals
  WHERE name = 'Jehangir Hospital'
    AND branch_address = '32, Sassoon Road, Pune - 411001'
);
