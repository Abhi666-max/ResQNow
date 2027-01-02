-- Migration 0051 (NOT executed): Restore previously working hospitals
-- Reactivates 'Jehangir Hospital' and 'Noble Hospitals & Research Centre'
-- (exact names verified from supabase/seed_hospitals.sql), and deactivates
-- 'Ekanshi Multispeciality Hospital' and 'Sahyadri Super Speciality Hospital, Hadapsar'
-- (exact names verified from supabase/migrations/0038_configure_two_hadapsar_hospitals.sql).
-- Updates ONLY is_active; preserves all IDs, names, addresses, coordinates,
-- verification statuses, and foreign-key relationships. Idempotent and safe to rerun.

DO $$
DECLARE
  v_jehangir_count INTEGER;
  v_noble_count INTEGER;
  v_ekanshi_count INTEGER;
  v_sahyadri_count INTEGER;
BEGIN
  SELECT COUNT(*) INTO v_jehangir_count
  FROM public.hospitals WHERE name = 'Jehangir Hospital';

  SELECT COUNT(*) INTO v_noble_count
  FROM public.hospitals WHERE name = 'Noble Hospitals & Research Centre';

  SELECT COUNT(*) INTO v_ekanshi_count
  FROM public.hospitals WHERE name = 'Ekanshi Multispeciality Hospital';

  SELECT COUNT(*) INTO v_sahyadri_count
  FROM public.hospitals WHERE name = 'Sahyadri Super Speciality Hospital, Hadapsar';

  IF v_jehangir_count <> 1 THEN
    RAISE EXCEPTION 'Expected exactly 1 row for Jehangir Hospital, found %', v_jehangir_count;
  END IF;
  IF v_noble_count <> 1 THEN
    RAISE EXCEPTION 'Expected exactly 1 row for Noble Hospitals & Research Centre, found %', v_noble_count;
  END IF;
  IF v_ekanshi_count <> 1 THEN
    RAISE EXCEPTION 'Expected exactly 1 row for Ekanshi Multispeciality Hospital, found %', v_ekanshi_count;
  END IF;
  IF v_sahyadri_count <> 1 THEN
    RAISE EXCEPTION 'Expected exactly 1 row for Sahyadri Super Speciality Hospital, Hadapsar, found %', v_sahyadri_count;
  END IF;

  -- Reactivate the two previously working hospitals
  UPDATE public.hospitals
  SET is_active = true
  WHERE name IN ('Jehangir Hospital', 'Noble Hospitals & Research Centre')
    AND is_active IS DISTINCT FROM true;

  -- Deactivate the two recently configured Hadapsar hospitals
  UPDATE public.hospitals
  SET is_active = false
  WHERE name IN (
    'Ekanshi Multispeciality Hospital',
    'Sahyadri Super Speciality Hospital, Hadapsar'
  )
    AND is_active IS DISTINCT FROM false;
END $$;

-- Post-migration verification
SELECT id, name, branch_address, lat, lng, is_active, verification_status
FROM public.hospitals
WHERE name IN (
  'Jehangir Hospital',
  'Noble Hospitals & Research Centre',
  'Ekanshi Multispeciality Hospital',
  'Sahyadri Super Speciality Hospital, Hadapsar'
)
ORDER BY name;
