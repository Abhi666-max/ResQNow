-- Phase 35: Expand emergency_requests_emergency_type_check to allow stroke and breathing
-- Preserves TEXT column type, NOT NULL, and DEFAULT 'general'.

ALTER TABLE public.emergency_requests
  DROP CONSTRAINT IF EXISTS emergency_requests_emergency_type_check,
  ADD CONSTRAINT emergency_requests_emergency_type_check
    CHECK (emergency_type IN ('cardiac', 'trauma', 'maternity', 'general', 'stroke', 'breathing'));
