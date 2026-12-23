-- 0017_trip_feedback_and_ratings.sql
-- Immutable patient feedback & 1-5 star driver ratings for completed trips.

CREATE TABLE IF NOT EXISTS public.trip_feedback (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  request_id UUID NOT NULL UNIQUE REFERENCES public.emergency_requests(id) ON DELETE CASCADE,
  patient_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  driver_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  rating INTEGER NOT NULL CHECK (rating >= 1 AND rating <= 5),
  comment TEXT,
  is_anonymous BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE public.trip_feedback ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.trip_feedback FORCE ROW LEVEL SECURITY;

CREATE POLICY "trip_feedback_select_participant"
  ON public.trip_feedback
  FOR SELECT
  TO authenticated
  USING (
    patient_id = auth.uid()
    OR driver_id = auth.uid()
    OR public.get_my_role() = 'admin'
  );

CREATE POLICY "trip_feedback_insert_completed_patient"
  ON public.trip_feedback
  FOR INSERT
  TO authenticated
  WITH CHECK (
    patient_id = auth.uid()
    AND EXISTS (
      SELECT 1
      FROM public.emergency_requests r
      WHERE r.id = request_id
        AND r.patient_id = auth.uid()
        AND r.status = 'completed'
    )
  );
