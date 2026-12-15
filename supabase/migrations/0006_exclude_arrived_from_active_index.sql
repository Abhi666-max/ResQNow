-- 0006_exclude_arrived_from_active_index.sql
-- ResQNow Phase 3D: Exclude 'arrived' from the one-active-request-per-patient unique index
-- so patients can book a new request after a simulated trip reaches 'arrived'.

DROP INDEX IF EXISTS public.uq_requests_patient_active;

CREATE UNIQUE INDEX uq_requests_patient_active
  ON public.emergency_requests (patient_id)
  WHERE status IN ('requested', 'assigned', 'en_route', 'in_transit');
