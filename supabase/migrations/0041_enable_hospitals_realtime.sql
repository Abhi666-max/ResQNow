-- Enable Supabase Realtime for public.hospitals (idempotent).
-- Admin Fleet Command (src/app/(admin)/index.tsx) already subscribes to
-- postgres_changes on public.hospitals; existing RLS policies and grants
-- on public.hospitals remain unchanged.

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
    IF NOT EXISTS (
      SELECT 1
      FROM pg_publication_tables
      WHERE pubname = 'supabase_realtime'
        AND schemaname = 'public'
        AND tablename = 'hospitals'
    ) THEN
      ALTER PUBLICATION supabase_realtime ADD TABLE public.hospitals;
    END IF;
  END IF;
END $$;
