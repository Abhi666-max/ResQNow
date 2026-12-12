# ResQNow — Supabase Deployment & Verification Runbook

**Project:** ResQNow (`resqnow-org` / Region: Mumbai / Plan: Free)
**Scope:** Manual SQL Editor deployment of `0001_init_postgis_schema.sql`, `0002_rls_and_grants.sql`, and `0003_dispatch_and_rpcs.sql`, plus pre/post-deployment verification, security testing, runtime testing, and safe recovery.

> **Important Note on Live Verification:** Nothing in this runbook has been executed against the live Supabase project yet. All SQL queries and expectations marked **Verify on Live DB** cannot be confirmed from local files alone.

---

## 1. Deployment Prerequisites

### 1.1 Supabase Project & Region
- Confirm you are logged into the Supabase Dashboard for:
  - **Organization:** `resqnow-org`
  - **Project:** `ResQNow`
  - **Region:** `Mumbai` (`ap-south-1`)
  - **Plan:** `Free` (no billing or paid add-ons enabled)
  - **Status:** `Healthy`

### 1.2 Required Database Permissions & Extensions
- Migrations must execute in the **Supabase SQL Editor** as the **`postgres`** role.
- Required extensions (installed into `extensions` schema by `0001`):
  - `postgis`
  - `pgcrypto`
- Required role behavior (Verify on Live DB):
  - `postgres` must have `rolbypassrls = true` (`BYPASSRLS`) so `postgres`-owned `SECURITY DEFINER` helpers (`get_my_role()`, `is_my_active_ambulance()`) bypass `FORCE ROW LEVEL SECURITY` cleanly without recursion.

### 1.3 Required Environment Variables & Secret-Handling Rules
From `.env.example`, the Android mobile client may **only** contain:
- `EXPO_PUBLIC_SUPABASE_URL`
- `EXPO_PUBLIC_SUPABASE_ANON_KEY`

**Strict Secret Rules:**
- **NEVER** place `SUPABASE_SERVICE_ROLE_KEY`, database passwords, or `ORS_API_KEY` in `.env`, `EXPO_PUBLIC_*` variables, client TypeScript files, or Git.
- Store `ORS_API_KEY` and `SUPABASE_SERVICE_ROLE_KEY` exclusively in **Supabase Edge Function Secrets** (in Phase 3).
- Never commit `.env` (already excluded by `.gitignore`).

---

## 2. Migration Execution

### 2.1 Exact Execution Order & Dependencies
Execute each migration file **one at a time** in the Supabase SQL Editor in this exact order:

1. **`supabase/migrations/0001_init_postgis_schema.sql`** (`WRITE`)
   - Creates `extensions` schema, `postgis`, `pgcrypto`, all 5 tables (`profiles`, `ambulances`, `emergency_requests`, `request_status_logs`, `simulation_trips`), spatial/unique indexes (`idx_ambulances_location_gist`, `idx_ambulances_available`, `uq_requests_patient_active`, `idx_requests_ambulance_active`), and triggers (`handle_new_user`, `prevent_profile_role_change`).
2. **`supabase/migrations/0002_rls_and_grants.sql`** (`WRITE`)
   - **Depends on `0001`:** Requires all 5 tables and `profiles`/`emergency_requests`/`ambulances` columns to exist.
   - Enables and forces RLS (`ENABLE` + `FORCE ROW LEVEL SECURITY`), revokes direct table mutations, creates `get_my_role()` and `is_my_active_ambulance(UUID)`, creates all RLS policies, and idempotently adds `public.ambulances` and `public.emergency_requests` to `supabase_realtime`.
3. **`supabase/migrations/0003_dispatch_and_rpcs.sql`** (`WRITE`)
   - **Depends on `0001` and `0002`:** Requires tables, `extensions` PostGIS functions, `uq_requests_patient_active`, and `public.get_my_role()`.
   - Creates all 9 hardened `SECURITY DEFINER` RPCs and applies `REVOKE ALL ... FROM PUBLIC, anon` / `GRANT EXECUTE ... TO authenticated`.

### 2.2 Safe SQL Editor Procedure
1. Complete **Section 3 (Pre-Deployment Verification)** first.
2. Open `supabase/migrations/0001_init_postgis_schema.sql`, copy its **entire** contents into a new SQL Editor tab, and click **Run**. Confirm `Success. No rows returned`.
3. Open a fresh SQL Editor tab, paste `supabase/migrations/0002_rls_and_grants.sql`, and click **Run**. Confirm `Success`.
4. Open a fresh SQL Editor tab, paste `supabase/migrations/0003_dispatch_and_rpcs.sql`, and click **Run**. Confirm `Success`.
5. **Do NOT** concatenate all three files into a single unreviewed script.
6. Run **Section 4 (Post-Deployment Verification)** immediately after `0003` succeeds.

### 2.3 What to Do If a Migration Fails Partway
- **STOP immediately.** Do not blindly rerun the failed migration or run the next migration (`0002` or `0003`).
- Copy the exact PostgreSQL error message and SQLSTATE code.
- Note that the Supabase SQL Editor may execute statements in a single transaction or stop at the failing statement depending on client wrapping—inspect which objects were actually created using the `READ-ONLY` queries in Section 4 before taking any corrective action (see Section 7).

---

## 3. Pre-Deployment Verification (All `READ-ONLY`)

Run these queries in the Supabase SQL Editor **before** running `0001`:

```sql
-- [READ-ONLY] 1. Verify current user & postgres BYPASSRLS / superuser status (Verify on Live DB)
SELECT current_user, rolname, rolsuper, rolbypassrls
FROM pg_roles
WHERE rolname IN ('postgres', current_user);
```

```sql
-- [READ-ONLY] 2. Check existing extensions and schemas (Verify on Live DB)
SELECT e.extname, n.nspname AS schema_name, e.extversion
FROM pg_extension e
JOIN pg_namespace n ON n.oid = e.extnamespace
WHERE e.extname IN ('postgis', 'pgcrypto');
```

```sql
-- [READ-ONLY] 3. Check extensions schema existence
SELECT nspname
FROM pg_namespace
WHERE nspname = 'extensions';
```

```sql
-- [READ-ONLY] 4. Check supabase_realtime publication existence & current tables
SELECT p.pubname, pt.schemaname, pt.tablename
FROM pg_publication p
LEFT JOIN pg_publication_tables pt ON pt.pubname = p.pubname
WHERE p.pubname = 'supabase_realtime';
```

```sql
-- [READ-ONLY] 5. Check existing public tables to confirm clean slate before 0001
SELECT tablename
FROM pg_tables
WHERE schemaname = 'public'
ORDER BY tablename;
```

---

## 4. Post-Deployment Verification (All `READ-ONLY`)

Run these queries **after** `0001` → `0002` → `0003` complete:

```sql
-- [READ-ONLY] 1. Verify all 5 application tables exist with ENABLE + FORCE RLS
SELECT c.relname AS table_name,
       c.relrowsecurity AS rls_enabled,
       c.relforcerowsecurity AS force_rls_enabled
FROM pg_class c
JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE n.nspname = 'public'
  AND c.relkind = 'r'
  AND c.relname IN ('profiles', 'ambulances', 'emergency_requests', 'request_status_logs', 'simulation_trips')
ORDER BY c.relname;
-- Expected: 5 rows, all with rls_enabled = true AND force_rls_enabled = true.
```

```sql
-- [READ-ONLY] 2. Verify all 13 functions/triggers exist with expected security context and fixed search_path
SELECT p.proname AS function_name,
       p.prosecdef AS is_security_definer,
       p.proconfig AS function_config
FROM pg_proc p
JOIN pg_namespace n ON n.oid = p.pronamespace
WHERE n.nspname = 'public'
  AND p.proname IN (
    'handle_new_user', 'prevent_profile_role_change',
    'get_my_role', 'is_my_active_ambulance',
    'create_and_dispatch_request', 'advance_trip_status',
    'reject_assigned_request', 'set_driver_availability',
    'update_ambulance_location', 'get_nearby_ambulance_summary',
    'seed_simulated_fleet', 'init_simulated_trip', 'step_simulated_trip'
  )
ORDER BY p.proname;
-- Expected: 13 rows, all with search_path configured.
--   - prevent_profile_role_change: is_security_definer = false (intentionally SECURITY INVOKER so current_user reflects the invoking database role).
--   - All other 12 functions: is_security_definer = true.
```

```sql
-- [READ-ONLY] 3. Verify anon/PUBLIC have NO EXECUTE on callable RPCs/helpers
SELECT p.proname,
       has_function_privilege('anon', p.oid, 'EXECUTE') AS anon_can_exec,
       has_function_privilege('authenticated', p.oid, 'EXECUTE') AS auth_can_exec
FROM pg_proc p
JOIN pg_namespace n ON n.oid = p.pronamespace
WHERE n.nspname = 'public'
  AND p.proname IN (
    'get_my_role', 'is_my_active_ambulance',
    'create_and_dispatch_request', 'advance_trip_status',
    'reject_assigned_request', 'set_driver_availability',
    'update_ambulance_location', 'get_nearby_ambulance_summary',
    'seed_simulated_fleet', 'init_simulated_trip', 'step_simulated_trip'
  )
ORDER BY p.proname;
-- Expected: anon_can_exec = false, auth_can_exec = true for all 11 rows.
```

```sql
-- [READ-ONLY] 4. Verify supabase_realtime contains ONLY ambulances and emergency_requests
SELECT schemaname, tablename
FROM pg_publication_tables
WHERE pubname = 'supabase_realtime'
  AND schemaname = 'public'
ORDER BY tablename;
-- Expected: ambulances, emergency_requests (2 rows only).
```

```sql
-- [READ-ONLY] 5. Verify spatial, partial, and unique indexes exist
SELECT tablename, indexname, indexdef
FROM pg_indexes
WHERE schemaname = 'public'
  AND indexname IN (
    'idx_ambulances_location_gist',
    'idx_ambulances_available',
    'uq_requests_patient_active',
    'idx_requests_ambulance_active'
  )
ORDER BY indexname;
-- Expected: 4 rows; uq_requests_patient_active must show CREATE UNIQUE INDEX.
```

```sql
-- [READ-ONLY] 6. Verify PostGIS geography access
SELECT extensions.PostGIS_Version();
```

```sql
-- [READ-ONLY] 7. Verify required triggers exist and are enabled
SELECT n.nspname AS table_schema,
       c.relname AS table_name,
       t.tgname AS trigger_name,
       t.tgenabled AS trigger_enabled_state
FROM pg_trigger t
JOIN pg_class c ON c.oid = t.tgrelid
JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE NOT t.tgisinternal
  AND (
    (n.nspname = 'auth' AND c.relname = 'users' AND t.tgname = 'on_auth_user_created')
    OR (n.nspname = 'public' AND c.relname = 'profiles' AND t.tgname = 'trg_prevent_profile_role_change')
  )
ORDER BY n.nspname, c.relname, t.tgname;
-- Expected: 2 rows, both with trigger_enabled_state = 'O' (origin/enabled, not 'D').
```

```sql
-- [READ-ONLY] 8a. Verify RLS policies for all 5 application tables
SELECT schemaname, tablename, policyname, roles, cmd
FROM pg_policies
WHERE schemaname = 'public'
  AND tablename IN ('profiles', 'ambulances', 'emergency_requests', 'request_status_logs', 'simulation_trips')
ORDER BY tablename, policyname;
-- Expected: profiles (SELECT, UPDATE), ambulances (SELECT), emergency_requests (SELECT),
--           request_status_logs (SELECT), simulation_trips (SELECT).
```

```sql
-- [READ-ONLY] 8b. Verify table privileges (anon has none; authenticated has SELECT + profiles UPDATE only)
SELECT grantee, table_name, privilege_type
FROM information_schema.role_table_grants
WHERE table_schema = 'public'
  AND table_name IN ('profiles', 'ambulances', 'emergency_requests', 'request_status_logs', 'simulation_trips')
  AND grantee IN ('anon', 'authenticated')
ORDER BY grantee, table_name, privilege_type;
-- Expected: 0 rows for anon; authenticated has SELECT on all 5 tables and UPDATE on profiles only.
```

```sql
-- [READ-ONLY] 8c. Verify profiles column-level UPDATE privileges (role must NOT be updatable)
SELECT grantee, column_name, privilege_type
FROM information_schema.column_privileges
WHERE table_schema = 'public'
  AND table_name = 'profiles'
  AND grantee IN ('anon', 'authenticated')
  AND privilege_type IN ('INSERT', 'UPDATE')
ORDER BY grantee, column_name, privilege_type;
-- Expected: authenticated has UPDATE only on full_name and phone (zero rows for role; 0 rows for anon).
```

---

## 5. Security Testing Plan (Executed After Deployment & Demo Seed)

Use disposable test accounts (`patient_a@test.local`, `patient_b@test.local`, `driver_1@test.local`, `admin_1@test.local`—never real personal data).

1. **Signup Role Assignment (`handle_new_user`):**
   - Sign up via Supabase Auth client with `options: { data: { role: 'admin' } }`.
   - Verify `profiles.role` in DB is `'patient'`, **not** `'admin'`.
2. **Role Immutability (`prevent_profile_role_change` & Column Grants):**
   - As `patient_a` (`authenticated` JWT), attempt `supabase.from('profiles').update({ role: 'admin' }).eq('id', uid)`.
   - Expected: Rejected by column privilege (`permission denied for table profiles`) and/or `ROLE_CHANGE_FORBIDDEN` trigger.
3. **Unauthorized RPC Calls:**
   - As `patient_a`, call `seed_simulated_fleet`, `init_simulated_trip`, `set_driver_availability`, `update_ambulance_location`.
   - Expected: All fail with `UNAUTHORIZED`.
4. **Cross-Patient Isolation & Location Privacy:**
   - As `patient_b`, query `emergency_requests` and `ambulances` while `patient_a` has an active assigned request.
   - Expected: `patient_b` receives **0 rows** from both tables (and 0 Realtime events for `patient_a`'s assigned ambulance).
   - Call `get_nearby_ambulance_summary` as `patient_b`: verify only 3-decimal rounded coordinates (~110m) and `vehicle_type` / `is_simulated` / `distance_meters` are returned (no `id`, `driver_id`, `driver_name`, or `vehicle_number`).
5. **Driver Isolation:**
   - As `driver_1`, attempt `advance_trip_status` or `reject_assigned_request` on a request assigned to a different ambulance.
   - Expected: Fails with `UNAUTHORIZED`.

---

## 6. Runtime Testing Plan (Staged Execution)

Run in sequence using test accounts (after Phase 2/3 client or SQL `request.jwt.claims` simulation):

1. **Seed Simulated Fleet (`WRITE` as Admin):** Call `seed_simulated_fleet(18.458, 73.896)` → verify 4 `SIM-*` units created with `is_simulated = true`, `driver_availability = 'online'`, `status = 'available'`.
2. **Patient Request & Nearest Assignment (`WRITE` as Patient):**
   - **Strict Testing Precaution:** Ensure **no real `online` ambulances** (`is_simulated = false`, `driver_availability = 'online'`) exist within the 25 km dispatch radius during simulated fleet testing. `p_prefer_simulated = true` *prefers* simulated units (`ORDER BY (a.is_simulated = p_prefer_simulated) DESC`), but does **not** guarantee simulated-only dispatch if all simulated units are unavailable and a real online unit is in range.
   - Call `create_and_dispatch_request(18.458, 73.896, 'cardiac', null, null, true)` → verify `assigned = true`, **`is_simulated = true`** (confirm before continuing), nearest `SIM-*` unit locked (`status = 'assigned'`), and `request_status_logs` has `requested -> assigned`.
3. **Concurrent Duplicate Protection (`WRITE` as same Patient):** Call `create_and_dispatch_request` again while active → verify `reason = 'DUPLICATE_ACTIVE_REQUEST'` and `uq_requests_patient_active` prevents a 2nd active row.
4. **Driver Rejection & Re-Dispatch (`WRITE` as Driver/Admin):** Call `reject_assigned_request(request_id, 'test')` → verify rejecting unit returns to `available`, `request_status_logs` records `assigned -> rejected -> assigned`, and the 2nd nearest unit is assigned.
5. **Driver Progression (`WRITE` as Driver/Admin):** Call `advance_trip_status` through `en_route` → `arrived` → `in_transit` → `completed` → verify ambulance returns to `available` (only if `driver_availability = 'online'`).
6. **Simulation Route & Stepping (`WRITE` as `service_role`/Admin then Patient):** Call `init_simulated_trip` (2+ valid `[lng, lat]` points), then `step_simulated_trip` every 2.5s → verify 2s throttle (`THROTTLED` if called < 2s), Realtime updates on Patient client, and automatic stop at `'arrived'`. *(Note: No pause/resume RPC currently exists and `authenticated` Admins cannot directly update `simulation_trips.is_paused`; pause/resume is a future feature and is not part of current deployment testing.)*

---

## 7. Rollback & Recovery

> **Note:** ResQNow does not use a custom migration-tracking table in `public`; migrations are applied sequentially via SQL Editor. **Never** drop the Supabase project or delete real user data as a routine rollback.

- **Reversible Actions:**
  - `0003` RPCs: Can be safely replaced (`CREATE OR REPLACE FUNCTION ...`) or dropped individually (`DROP FUNCTION IF EXISTS ...`).
  - `0002` policies/grants: Individual `DROP POLICY IF EXISTS` / `REVOKE` / `CREATE POLICY` statements can be adjusted without touching table data.
  - Simulated demo data: `seed_simulated_fleet` safely resets `SIM-*` units and `simulation_trips` without affecting real units or profiles.
- **Non-Reversible / High-Impact Actions (Require Manual Review):**
  - Dropping tables in `0001` (`DROP TABLE ... CASCADE`) destroys stored data and should **never** be run routinely once users exist.
  - Modifying `handle_new_user` or `auth.users` triggers affects all new sign-ups.
- **Partial Migration Failure Recovery:**
  1. Run the `READ-ONLY` inspection queries in Section 4 to see exactly which tables, indexes, policies, or functions exist.
  2. Fix the specific failing statement before continuing.
  3. Only `0002`'s `supabase_realtime` block and `0003`'s `CREATE OR REPLACE FUNCTION` statements are inherently idempotent; `0001` `CREATE TABLE` / `CREATE INDEX` / `CREATE TRIGGER` statements will error if partially applied and must be reconciled manually before retrying.

---

## 8. Deployment Approval Checklist

### Ready Before Migration
- [ ] Confirmed Supabase project is `ResQNow` (`resqnow-org`, `Mumbai`, `Free` plan, `Healthy`).
- [ ] Executed Section 3 `READ-ONLY` pre-deployment checks (`postgres` `rolbypassrls`, `extensions` schema, `supabase_realtime`).

### Ready After Migration
- [ ] `0001` → `0002` → `0003` executed sequentially without errors.
- [ ] All 10 `READ-ONLY` post-deployment verification queries in Section 4 passed (tables, RLS/FORCE RLS, 13 functions, grants, Realtime, indexes, PostGIS, triggers, policies, column privileges).
- [ ] Security tests in Section 5 verified (`handle_new_user`, role immutability, cross-patient isolation).

### Ready Before Android App Configuration
- [ ] Local `.env` created from `.env.example` with **only** `EXPO_PUBLIC_SUPABASE_URL` and `EXPO_PUBLIC_SUPABASE_ANON_KEY`.
- [ ] Confirmed zero `service_role` or `ORS_API_KEY` values exist in `.env` or `src/`.

### Ready Before Demo
- [ ] `seed_simulated_fleet` verified around demo venue coordinates.
- [ ] End-to-end runtime test (Section 6) verified on physical Android device.
- [ ] Confirmed Supabase Free Tier project is active (not paused due to 7-day inactivity).
