# RLS & Authentication Security

- **RLS:** `ENABLE` and `FORCE ROW LEVEL SECURITY` on all 8 application tables.
- **Role Protection:** `handle_new_user()` sets `role = 'patient'` on signup; `prevent_profile_role_change()` (`SECURITY INVOKER`) and column-level `UPDATE` grants block client-side role escalation.
- **Location Privacy:** `get_nearby_ambulance_summary` returns rounded (~110m) coordinates without driver PII.
- **RPC Hardening:** All `SECURITY DEFINER` RPCs set `SET search_path = public, extensions, pg_temp`, revoke `EXECUTE` from `PUBLIC`/`anon`, and validate `auth.uid()` ownership/role.
- **Lock Ordering (`0012`):** Canonical lock order `emergency_requests → ambulances → dispatch_offers` prevents deadlocks across concurrent accept, reject, expire, cancel, and offline transitions.
