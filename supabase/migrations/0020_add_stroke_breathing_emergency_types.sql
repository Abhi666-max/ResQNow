-- Phase 35: Add 'stroke' and 'breathing' to public.emergency_type enum idempotently

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM pg_type t
    JOIN pg_namespace n ON n.oid = t.typnamespace
    WHERE n.nspname = 'public' AND t.typname = 'emergency_type'
  ) THEN
    IF NOT EXISTS (
      SELECT 1 FROM pg_enum e
      JOIN pg_type t ON t.oid = e.enumtypid
      WHERE t.typname = 'emergency_type' AND e.enumlabel = 'stroke'
    ) THEN
      ALTER TYPE public.emergency_type ADD VALUE 'stroke';
    END IF;

    IF NOT EXISTS (
      SELECT 1 FROM pg_enum e
      JOIN pg_type t ON t.oid = e.enumtypid
      WHERE t.typname = 'emergency_type' AND e.enumlabel = 'breathing'
    ) THEN
      ALTER TYPE public.emergency_type ADD VALUE 'breathing';
    END IF;
  END IF;
END
$$;
