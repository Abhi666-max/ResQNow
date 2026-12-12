-- 0002_rls_and_grants.sql
-- ResQNow Phase 1: RLS Policies, Column-Level Grants, Realtime Publication

-- Enable & Force RLS on all application tables
-- Assumption to verify post-deployment: migrations run as `postgres` (with
-- BYPASSRLS on Supabase), so postgres-owned SECURITY DEFINER helpers
-- (get_my_role, is_my_active_ambulance) bypass RLS cleanly without recursion.
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.profiles FORCE ROW LEVEL SECURITY;

ALTER TABLE public.ambulances ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ambulances FORCE ROW LEVEL SECURITY;

ALTER TABLE public.emergency_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.emergency_requests FORCE ROW LEVEL SECURITY;

ALTER TABLE public.request_status_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.request_status_logs FORCE ROW LEVEL SECURITY;

ALTER TABLE public.simulation_trips ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.simulation_trips FORCE ROW LEVEL SECURITY;

-- Restrict direct table mutations from client roles
REVOKE ALL ON public.profiles FROM anon, authenticated;
GRANT SELECT ON public.profiles TO authenticated;
GRANT UPDATE (full_name, phone) ON public.profiles TO authenticated;

REVOKE ALL ON public.ambulances FROM anon, authenticated;
GRANT SELECT ON public.ambulances TO authenticated;

REVOKE ALL ON public.emergency_requests FROM anon, authenticated;
GRANT SELECT ON public.emergency_requests TO authenticated;

REVOKE ALL ON public.request_status_logs FROM anon, authenticated;
GRANT SELECT ON public.request_status_logs TO authenticated;

REVOKE ALL ON public.simulation_trips FROM anon, authenticated;
GRANT SELECT ON public.simulation_trips TO authenticated;

-- Helper: get_my_role()
CREATE OR REPLACE FUNCTION public.get_my_role()
RETURNS TEXT
LANGUAGE sql
SECURITY DEFINER
STABLE
SET search_path = public, pg_temp
AS $$
  SELECT role FROM public.profiles WHERE id = auth.uid();
$$;

REVOKE ALL ON FUNCTION public.get_my_role() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_my_role() TO authenticated;

-- Helper: is_my_active_ambulance(p_ambulance_id)
-- Breaks mutual RLS recursion between ambulances and emergency_requests while
-- scoping strictly to auth.uid()'s own active emergency request.
CREATE OR REPLACE FUNCTION public.is_my_active_ambulance(p_ambulance_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
SECURITY DEFINER
STABLE
SET search_path = public, pg_temp
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.emergency_requests er
    WHERE er.ambulance_id = p_ambulance_id
      AND er.patient_id = auth.uid()
      AND er.status IN ('assigned', 'en_route', 'arrived', 'in_transit')
  );
$$;

REVOKE ALL ON FUNCTION public.is_my_active_ambulance(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_my_active_ambulance(UUID) TO authenticated;

-- Profiles RLS
CREATE POLICY "profiles_select_own_or_admin"
  ON public.profiles FOR SELECT
  TO authenticated
  USING (id = auth.uid() OR public.get_my_role() = 'admin');

CREATE POLICY "profiles_update_own_safe"
  ON public.profiles FOR UPDATE
  TO authenticated
  USING (id = auth.uid())
  WITH CHECK (id = auth.uid());

-- Ambulances RLS (Privacy-scoped: only driver, admin, or actively assigned patient)
CREATE POLICY "ambulances_select_authorized"
  ON public.ambulances FOR SELECT
  TO authenticated
  USING (
    driver_id = auth.uid()
    OR public.get_my_role() = 'admin'
    OR public.is_my_active_ambulance(id)
  );

-- Emergency Requests RLS
CREATE POLICY "requests_select_authorized"
  ON public.emergency_requests FOR SELECT
  TO authenticated
  USING (
    patient_id = auth.uid()
    OR public.get_my_role() = 'admin'
    OR EXISTS (
      SELECT 1
      FROM public.ambulances a
      WHERE a.id = emergency_requests.ambulance_id
        AND a.driver_id = auth.uid()
    )
  );

-- Request Status Logs RLS
CREATE POLICY "logs_select_authorized"
  ON public.request_status_logs FOR SELECT
  TO authenticated
  USING (
    public.get_my_role() = 'admin'
    OR EXISTS (
      SELECT 1
      FROM public.emergency_requests er
      LEFT JOIN public.ambulances a ON a.id = er.ambulance_id
      WHERE er.id = request_status_logs.request_id
        AND (er.patient_id = auth.uid() OR a.driver_id = auth.uid())
    )
  );

-- Simulation Trips RLS
CREATE POLICY "simulation_trips_select_authorized"
  ON public.simulation_trips FOR SELECT
  TO authenticated
  USING (
    public.get_my_role() = 'admin'
    OR EXISTS (
      SELECT 1
      FROM public.emergency_requests er
      WHERE er.id = simulation_trips.request_id
        AND er.patient_id = auth.uid()
        AND er.is_simulated = true
    )
  );

-- Realtime Publication (only ambulances and emergency_requests, idempotent)
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
    IF NOT EXISTS (
      SELECT 1
      FROM pg_publication_tables
      WHERE pubname = 'supabase_realtime'
        AND schemaname = 'public'
        AND tablename = 'ambulances'
    ) THEN
      ALTER PUBLICATION supabase_realtime ADD TABLE public.ambulances;
    END IF;

    IF NOT EXISTS (
      SELECT 1
      FROM pg_publication_tables
      WHERE pubname = 'supabase_realtime'
        AND schemaname = 'public'
        AND tablename = 'emergency_requests'
    ) THEN
      ALTER PUBLICATION supabase_realtime ADD TABLE public.emergency_requests;
    END IF;
  END IF;
END $$;
