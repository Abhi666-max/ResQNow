-- 0014_trip_messages_and_voice_notes.sql
-- ResQNow: Request-specific User <-> Driver real-time text chat & voice notes
-- Unlocks only after driver accepts (assigned, en_route, arrived, in_transit).

CREATE TABLE IF NOT EXISTS public.trip_messages (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  request_id UUID NOT NULL REFERENCES public.emergency_requests(id) ON DELETE CASCADE,
  sender_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  sender_role TEXT NOT NULL CHECK (sender_role IN ('patient', 'driver')),
  message_type TEXT NOT NULL DEFAULT 'text' CHECK (message_type IN ('text', 'voice')),
  body TEXT,
  audio_path TEXT,
  audio_duration_ms INTEGER,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_trip_messages_request_created
  ON public.trip_messages (request_id, created_at ASC);

ALTER TABLE public.trip_messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.trip_messages FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS trip_messages_select_participants ON public.trip_messages;
CREATE POLICY trip_messages_select_participants
  ON public.trip_messages
  FOR SELECT
  TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.emergency_requests r
      LEFT JOIN public.ambulances a ON a.id = r.ambulance_id
      WHERE r.id = trip_messages.request_id
        AND (
          r.patient_id = auth.uid()
          OR a.driver_id = auth.uid()
          OR public.get_my_role() = 'admin'
        )
    )
  );

DROP POLICY IF EXISTS trip_messages_insert_active_participants ON public.trip_messages;
CREATE POLICY trip_messages_insert_active_participants
  ON public.trip_messages
  FOR INSERT
  TO authenticated
  WITH CHECK (
    sender_id = auth.uid()
    AND EXISTS (
      SELECT 1
      FROM public.emergency_requests r
      LEFT JOIN public.ambulances a ON a.id = r.ambulance_id
      WHERE r.id = trip_messages.request_id
        AND r.status IN ('assigned', 'en_route', 'arrived', 'in_transit')
        AND (
          (r.patient_id = auth.uid() AND sender_role = 'patient')
          OR (a.driver_id = auth.uid() AND sender_role = 'driver')
        )
    )
  );

REVOKE ALL ON public.trip_messages FROM PUBLIC, anon;
GRANT SELECT, INSERT ON public.trip_messages TO authenticated;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
    IF NOT EXISTS (
      SELECT 1 FROM pg_publication_tables
      WHERE pubname = 'supabase_realtime'
        AND schemaname = 'public'
        AND tablename = 'trip_messages'
    ) THEN
      ALTER PUBLICATION supabase_realtime ADD TABLE public.trip_messages;
    END IF;
  END IF;
END $$;

-- Private Storage bucket for voice notes
INSERT INTO storage.buckets (id, name, public)
VALUES ('trip-voice-notes', 'trip-voice-notes', false)
ON CONFLICT (id) DO NOTHING;

DROP POLICY IF EXISTS voice_notes_insert_authenticated ON storage.objects;
CREATE POLICY voice_notes_insert_authenticated
  ON storage.objects
  FOR INSERT
  TO authenticated
  WITH CHECK (
    bucket_id = 'trip-voice-notes'
    AND (storage.foldername(name))[1] IS NOT NULL
  );

DROP POLICY IF EXISTS voice_notes_select_authenticated ON storage.objects;
CREATE POLICY voice_notes_select_authenticated
  ON storage.objects
  FOR SELECT
  TO authenticated
  USING (bucket_id = 'trip-voice-notes');
