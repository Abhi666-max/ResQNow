-- 0016_patient_medical_profile.sql
-- Adds private, user-editable medical profile fields to public.profiles.
-- Existing profiles RLS (auth.uid() = id) ensures users can read/update only their own medical data.

ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS blood_group TEXT
    CHECK (blood_group IS NULL OR blood_group IN ('A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-', 'Unknown')),
  ADD COLUMN IF NOT EXISTS allergies TEXT,
  ADD COLUMN IF NOT EXISTS medical_conditions TEXT,
  ADD COLUMN IF NOT EXISTS current_medications TEXT,
  ADD COLUMN IF NOT EXISTS emergency_contact_name TEXT,
  ADD COLUMN IF NOT EXISTS emergency_contact_phone TEXT,
  ADD COLUMN IF NOT EXISTS height_cm INTEGER
    CHECK (height_cm IS NULL OR (height_cm >= 30 AND height_cm <= 260)),
  ADD COLUMN IF NOT EXISTS weight_kg NUMERIC(5,1)
    CHECK (weight_kg IS NULL OR (weight_kg >= 2 AND weight_kg <= 400));
