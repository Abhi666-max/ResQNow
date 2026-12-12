# ResQNow — Phased Development Roadmap & Timeline

**Total Window:** ~24 Days (11 Dec 2026 – 4 Jan 2027)  
**Developer:** Solo Developer (AI-assisted) | **Budget:** ₹0

---

## Timeline Overview

| Phase | Target Dates | Duration | Focus |
|---|---|---|---|
| **Phase 1** | Dec 11 – Dec 14 | 4 Days | Project Bootstrap, Dev Build, Supabase & PostGIS Schema + Security |
| **Phase 2** | Dec 15 – Dec 17 | 3 Days | Auth, Role Gate, Out-of-Band Role Seeding & Design System |
| **Phase 3** | Dec 18 – Dec 21 | 4 Days | MapLibre, GPS, `create_and_dispatch_request` & Route-Aware ETA |
| **Phase 4** | Dec 22 – Dec 25 | 4 Days | Privacy-Scoped Realtime Tracking & Driver Console (Accept/Reject/Progress) |
| **Phase 5** | Dec 26 – Dec 29 | 4 Days | Admin Fleet Command & Admin-Independent Simulation Engine |
| **Phase 6** | Dec 30 – Jan 01 | 3 Days | Hardening, Automated/DB/Manual Testing, Local Release APK |
| **Buffer / Rehearsal** | Jan 02 – Jan 03 | 2 Days | Live Demo Rehearsal, Offline/Fallback Edge Cases, Pitch Prep |
| **Competition Day** | Jan 04, 2027 | — | Product-A-Thon Live Demo |

---

## Phase 1: Foundation, Dev Build & Backend Schema (Days 1–4)
**Dependencies:** None | **Priority:** P0 (Critical Path)

- [ ] **1.1** Initialize Git repository, Expo TypeScript app, Expo Router, NativeWind v4, Zustand, TanStack Query.
- [ ] **1.2** Configure `@maplibre/maplibre-react-native` and run `npx expo prebuild --platform android` + local Android Dev Build (`npx expo run:android`). *(De-risks native map module early).*
- [ ] **1.3** Create free-tier Supabase project; enable `postgis` extension in `extensions` schema.
- [ ] **1.4** Apply SQL migrations for `profiles`, `ambulances`, `emergency_requests`, `request_status_logs`, `simulation_trips`, spatial GIST indexes, and `handle_new_user` trigger (forces `role = 'patient'`, revokes `UPDATE (role)`).
- [ ] **1.5** Enforce RLS policies on all 5 tables (including privacy-scoped `ambulances` SELECT).
- [ ] **1.6** Implement hardened `SECURITY DEFINER` RPCs (`SET search_path = public, extensions, pg_temp`):
  - `create_and_dispatch_request` (`FOR UPDATE SKIP LOCKED`)
  - `advance_trip_status` (strict actor + transition matrix + `driver_availability` release check)
  - `reject_assigned_request` (release + atomic re-dispatch)
  - `set_driver_availability`
  - `update_ambulance_location`
  - `get_nearby_ambulance_summary` (rounded ~110m coords)
  - `seed_simulated_fleet`, `init_simulated_trip`, `step_simulated_trip`
- [ ] **1.7** Generate TypeScript database types (`supabase gen types typescript`).

---

## Phase 2: Authentication, Role Gate & Design System (Days 5–7)
**Dependencies:** Phase 1 | **Priority:** P0

- [ ] **2.1** Configure Supabase client in Expo (`expo-secure-store` for session persistence).
- [ ] **2.2** Build Login & Register screens (client registration always yields `patient` role).
- [ ] **2.3** Provision demo `patient`, `driver`, and `admin` accounts via `supabase/seed.sql` (never client-side role assignment).
- [ ] **2.4** Implement Role Gate in root `_layout.tsx` reading `profiles.role` and routing to `(patient)`, `(driver)`, or `(admin)`.
- [ ] **2.5** Build reusable UI primitives (`EmergencySOSButton`, `SimulatedBadge`, `ETACountdownCard`, `RoleHeaderBar`, `EmergencyTypeChips`, `AmbulanceMapMarker`).

---

## Phase 3: Geospatial Booking, Atomic Dispatch & Route ETA (Days 8–11)
**Dependencies:** Phase 1, Phase 2 | **Priority:** P0

- [ ] **3.1** Implement `expo-location` permission flow + live GPS hook + debounced Nominatim reverse geocoding (with coordinate fallback).
- [ ] **3.2** Build Patient `HomeMapScreen`: render user GPS puck + anonymized nearby availability from `get_nearby_ambulance_summary`.
- [ ] **3.3** Create Supabase Edge Function `get-route-eta` (OpenRouteService → OSRM → Haversine fallback; `ORS_API_KEY` stored only in Edge Function secrets).
- [ ] **3.4** Wire **One-Tap SOS** button to `create_and_dispatch_request` with haptic feedback and duplicate-request guard.
- [ ] **3.5** Build `no_ambulance` fallback UI (retry + 108/112 emergency dial link).

---

## Phase 4: Privacy-Scoped Realtime Tracking & Driver Console (Days 12–15)
**Dependencies:** Phase 3 | **Priority:** P0

- [ ] **4.1** Subscribe Patient `TrackingScreen` to RLS-scoped Supabase Realtime (`emergency_requests` + assigned `ambulances` row).
- [ ] **4.2** Render route polyline on MapLibre and smoothly interpolate ambulance marker movement.
- [ ] **4.3** Refresh dynamic ETA every 20s or >150m displacement via `get-route-eta`; support patient cancellation (`assigned` / `en_route` only).
- [ ] **4.4** Build Driver `DriverConsoleScreen`: `Online / Offline` toggle (`set_driver_availability`), foreground GPS broadcaster (`update_ambulance_location` every 4s).
- [ ] **4.5** Build Driver dispatch card: **Start En Route** (`advance_trip_status`), **Reject** (`reject_assigned_request`), and progression (`en_route` → `arrived` → `in_transit` → `completed`).

---

## Phase 5: Admin Fleet Command & Simulated Fleet Engine (Days 16–19)
**Dependencies:** Phase 4 | **Priority:** P0

- [ ] **5.1** Build Admin `FleetDashboardScreen`: live map of all units, active requests list, `Real` vs `Simulated` filters, and manual status override.
- [ ] **5.2** Build **Simulation Controller**: `Reset Demo Fleet` (`seed_simulated_fleet`) + Pause/Resume toggle.
- [ ] **5.3** Implement global `useSimulationTicker` in root `_layout.tsx` calling `init_simulated_trip` and `step_simulated_trip` every 2.5s when a simulated trip is active in foreground (works even when Admin screen is closed).
- [ ] **5.4** (Optional Stretch — **only if Days 16–19 finish early**): Minimal Next.js read-only Admin Fleet Map on Vercel Hobby free tier.

---

## Phase 6: Testing, Hardening & Release APK (Days 20–24)
**Dependencies:** Phase 5 | **Priority:** P0

- [ ] **6.1** Write unit tests (Jest/Vitest) for state-machine transitions, Haversine ETA fallback, and coordinate rounding.
- [ ] **6.2** Execute SQL/DB verification tests for concurrency, RLS, and role-escalation prevention.
- [ ] **6.3** Run end-to-end manual test checklist on physical Android device.
- [ ] **6.4** Build local release APK (`./gradlew assembleRelease`) and verify clean installation.
- [ ] **6.5** Rehearse 3–4 minute judge pitch twice; confirm Supabase project is active.

---

## Measurable Acceptance Criteria (Required for Sign-Off)

| # | Scenario | Measurable Verification Criteria |
|---|---|---|
| AC-01 | **Successful Patient Booking** | Tapping SOS invokes `create_and_dispatch_request` and transitions to `TrackingScreen` with `status = 'assigned'` in < 2s under normal network. |
| AC-02 | **Nearest Eligible Assignment** | Given 3 available units at 1.2 km, 3.0 km, and 5.0 km, RPC assigns the 1.2 km unit; offline units (`driver_availability = 'offline'`) are never selected. |
| AC-03 | **No Double Booking (DB Test)** | Firing 2 concurrent `create_and_dispatch_request` calls against 2 available units assigns 2 distinct `ambulance_id`s; a 3rd concurrent call returns `no_ambulance`. |
| AC-04 | **No-Ambulance Outcome** | With 0 available units within 25 km, request is saved with `status = 'no_ambulance'` and UI displays retry + 108/112 prompt. |
| AC-05 | **Driver Rejection & Re-Dispatch** | Driver calling `reject_assigned_request` on `assigned` trip releases their unit, logs `rejected`, and atomically assigns the next nearest unit (or `no_ambulance`). |
| AC-06 | **Patient Cancellation** | Patient can cancel when `assigned` or `en_route` (ambulance returns to `available` if driver is `online`, else `offline`); cancellation is rejected once `arrived` or `in_transit`. |
| AC-07 | **Driver Trip Progression** | Driver advances `assigned` → `en_route` → `arrived` → `in_transit` → `completed`; invalid jumps (e.g. `assigned` → `completed`) fail with `INVALID_TRANSITION`. |
| AC-08 | **Realtime Location Updates** | `update_ambulance_location` updates Patient's tracking marker within 3–5s; unrelated patients receive zero exact coordinates. |
| AC-09 | **ETA Updates & Fallback** | `get-route-eta` returns ORS route; simulated ORS failure triggers OSRM; simulated OSRM failure returns Haversine ETA without crashing UI. |
| AC-10 | **Unauthorized Access (DB Test)** | Patient A querying Patient B's `emergency_requests` or Driver A calling `advance_trip_status` on Driver B's trip fails / returns 0 rows. |
| AC-11 | **Admin Role Protection (DB Test)** | Sign-up with `role: 'admin'` metadata still creates `role = 'patient'`; `UPDATE profiles SET role = 'admin'` by authenticated user fails with permission error. |
| AC-12 | **Simulation Reliability** | After Admin taps `Reset Demo Fleet` and switches to Patient mode, tapping SOS moves the simulated ambulance along road waypoints every ~2.5s until arrival without Admin screen open. |
| AC-13 | **End-to-End Hackathon Demo** | Full 4-act demo completes cleanly on standalone Android APK with `SIMULATED` badges clearly visible. |

---

## Pre-Coding Validation Checklist

Before writing **any** application code in Phase 1, verify all items below:
- [ ] **Local Android Build Ready:** Android Studio, Android SDK, and `adb` are installed and a physical Android device (or emulator) is detected via `adb devices`.
- [ ] **Supabase Free-Tier Account Ready:** Free-tier project created; `postgis` extension availability confirmed.
- [ ] **External Free-Tier APIs Verified (`VERIFY BEFORE IMPLEMENTATION`):**
  - [ ] OpenRouteService free API key obtained and daily/minute limits confirmed.
  - [ ] OpenFreeMap style URL loads reliably in test request.
  - [ ] Nominatim `User-Agent` policy and fallback behavior confirmed.
- [ ] **Six Blueprint Docs Approved:** User has reviewed and approved `PRD.md`, `ARCHITECTURE.md`, `DATABASE.md`, `DESIGN_SYSTEM.md`, `TASKS.md`, and `AGENTS.md`.
