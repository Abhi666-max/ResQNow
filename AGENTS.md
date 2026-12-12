# AGENTS.md — AI Coding Agent & Engineering Standards for ResQNow

This file defines mandatory rules for any AI coding agent (and human contributor) working in the ResQNow repository.

---

## 1. Project Context & Non-Negotiable Constraints

- **Product:** ResQNow — Smart Ambulance Booking & Emergency Response System (Android-first single app with Patient, Driver, and Admin roles).
- **Budget:** ₹0. **Never** introduce paid SDKs, Google Maps API keys, paid SMS gateways, or services requiring billing.
- **Honesty Rule:** Never claim a feature, screen, RPC, or test works unless it has been implemented and verified by running the relevant command/test.

---

## 2. Architecture & Code Organization

- Use **Expo Router** file-based routing under `src/app/`:
  - `(auth)/` — Login, Register
  - `(patient)/` — Patient Home Map, Active Tracking
  - `(driver)/` — Driver Console, Active Trip
  - `(admin)/` — Fleet Command, Simulation Controls
- Keep business logic out of React components:
  - `src/services/` — Supabase queries, RPC wrappers, Edge Function callers
  - `src/stores/` — Zustand stores (auth/session, UI/simulation state)
  - `src/hooks/` — TanStack Query hooks, `useLocation`, `useRealtimeAmbulances`, `useSimulationTicker`
  - `src/components/` — Reusable UI primitives following `DESIGN_SYSTEM.md`
  - `src/types/` — Generated Supabase types + domain interfaces
  - `src/utils/` — Pure coordinate math, Haversine ETA fallback, status transition helpers

---

## 3. TypeScript & Code Quality Rules

- **Strict TypeScript:** `strict: true` in `tsconfig.json`. Zero `any` unless explicitly justified and isolated at an untyped boundary.
- **No Duplicate Logic:** Extract shared coordinate math, status label mappings, and error parsers into `src/utils/`.
- **Error Handling:** Every Supabase RPC, Edge Function call, and location request must handle failures gracefully with user-friendly messages and fallback behavior (ORS → OSRM → Haversine ETA).
- **No Dead/Fake Code:** Do not create stubbed buttons or hardcoded mock data disguised as live backend calls. Simulated fleet data must always flow through real Supabase tables with `is_simulated = true` and visible `SIMULATED` UI badges.

---

## 4. Security, Privacy & Backend Rules

- **Secrets:**
  - Only `EXPO_PUBLIC_SUPABASE_URL` and `EXPO_PUBLIC_SUPABASE_ANON_KEY` may exist in the mobile client.
  - **NEVER** put `SUPABASE_SERVICE_ROLE_KEY` or `ORS_API_KEY` in client code or `.env` variables prefixed with `EXPO_PUBLIC_`. Store them exclusively in Supabase Edge Function secrets.
- **Role & Privilege Protection:**
  - Never allow client-side registration or profile updates to set `role = 'admin'` or `role = 'driver'`. All sign-ups default to `patient` via DB trigger; `admin`/`driver` accounts are provisioned out-of-band.
  - Every `SECURITY DEFINER` RPC must include `SET search_path = public, extensions, pg_temp`, revoke `EXECUTE` from `PUBLIC`/`anon`, and validate `auth.uid()` ownership/role.
- **Location Privacy:**
  - Patient Home Map must use `get_nearby_ambulance_summary` (rounded ~110m coords, no driver PII).
  - Exact ambulance coordinates via RLS + Realtime are visible **only** to the assigned Patient, the owning Driver, and Admins.
- **Canonical RPCs & Atomic State:**
  - Use `create_and_dispatch_request` (with `FOR UPDATE SKIP LOCKED`), `advance_trip_status`, `reject_assigned_request`, `set_driver_availability`, `update_ambulance_location`, `seed_simulated_fleet`, `init_simulated_trip`, and `step_simulated_trip`. Never query-then-update from the client.

---

## 5. MapLibre, Location, Simulation & Realtime Rules

- **Build Requirement:** `@maplibre/maplibre-react-native` requires an Expo Development Build (`npx expo run:android`). Do not break native config plugins in `app.json` / `app.config.ts`.
- **Quota Protection:**
  - Throttle Driver GPS updates to **≥ 4 seconds** and Simulated steps (`step_simulated_trip`) to **≥ 2.5 seconds** (enforced idempotently in DB).
  - Throttle route/ETA API calls (`get-route-eta`) to **on-dispatch + every 20 seconds** (or >150m movement).
  - Always clean up Supabase Realtime subscriptions in `useEffect` return functions.
- **Simulation Ticker Placement:** Mount `useSimulationTicker` at the root app layout (not inside Admin-only screens) so simulated trips continue moving after switching to Patient mode.

---

## 6. Testing & Verification Standards

Before marking any task complete:
1. Run `npx tsc --noEmit` (zero TypeScript errors).
2. Run unit tests (`npm test`) for pure logic (state machine, ETA fallback, formatting).
3. Verify database migrations, RLS policies, concurrent dispatch, and role-escalation protections against Supabase.
4. On UI/map changes, verify on Android emulator or physical device.
