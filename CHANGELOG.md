# Changelog

All notable changes to **ResQNow** are documented in this file.

## [1.1.0] - 2027-01-02

Android `versionName`: `1.1.0` | `versionCode`: `3` | Package: `com.resqnow.app`

### Added
- **Floating Recenter Button (`src/components/TripMap.tsx`):** One-tap locate button at the bottom-right of the tracking map smoothly eases (`500 ms`) the camera back to the current ambulance location (or active destination) without modifying route or simulation state.
- **Assigned Driver Authorization for Hospital Transit (`supabase/migrations/0052_allow_driver_hospital_transit.sql`):** Extended `select_hospital_for_request` and `start_simulated_hospital_transit` to authorize the assigned driver (`v_amb_driver_id = auth.uid()`) alongside the patient and admin, using a scalar initialized `UUID` variable (`v_amb_driver_id UUID := NULL`).
- **Admin Fleet GPS Status Clarity (`src/utils/gpsStatus.ts`):** Distinguishes `Idle Demo Base`, `GPS Stale`, and `GPS Live` cleanly without modifying heartbeat or dispatch logic.
- **Assigned Driver Contact RPC (`supabase/migrations/0049_get_assigned_driver_contact.sql`):** Securely exposes only `full_name` and `phone` of the assigned driver for active requests belonging to the authenticated patient (or admin).
- **Regression Test Suites (`src/utils/__tests__/`):** Added/expanded unit and regression coverage across `geo.test.ts`, `tripMap.test.ts`, `lifecycleRouting.test.ts`, `gpsStatus.test.ts`, `simulationTicker.test.ts`, and `driverContact.test.ts` (41/41 passing).

### Changed
- **Strict Road-Following Simulation (`src/services/routing.ts`, `supabase/migrations/0048_remove_sim_straight_line_fallback.sql`):** Removed straight-line fallback route synthesis; simulated ambulances only advance along genuine road polylines (`source !== 'fallback'`, `length >= 2`).
- **Faster Smooth Simulation (`src/hooks/useSimulationTicker.ts`, `supabase/migrations/0046_faster_sim_step_cooldown_500ms.sql`, `0047_restore_sim_v_steps_6.sql`):** Configured `4x` simulation speed multiplier (`625 ms` client tick interval) paired with a `500 ms` backend cooldown.
- **Restored Verified Hospitals (`supabase/migrations/0051_restore_previous_hospitals.sql`):** Kept Jehangir Hospital and Noble Hospital active while deactivating the two temporary test hospitals.
- **Uncontrolled Map Camera with `fitBounds` (`src/components/TripMap.tsx`):** Replaced per-tick camera centering with an uncontrolled `CameraRef` + `initialViewState`. Frames the ambulance and destination once per leg using `fitBounds` (with degenerate-bounds fallback to `easeTo`), keeping manual pan, zoom, and rotate unobstructed.
- **Version Bump:** Synchronized `app.json`, `package.json`, and `android/app/build.gradle` to `1.1.0` (`versionCode 3`).

### Fixed
- **Premature `ARRIVED` After Driver Accept (`src/hooks/useSimulationTicker.ts`, `src/app/(patient)/tracking.tsx`):** Restricted `useSimulationTicker` strictly to `en_route` and `in_transit` (never `assigned`) and disabled premature `initSimulation` during `assigned` in Patient tracking.
- **Hospital-Leg Camera Off-Screen Glitch (`src/components/TripMap.tsx`):** Replaced fixed-zoom midpoint framing with `fitBounds` so both ambulance and hospital remain visible on longer hospital routes.
- **Ambulance Bearing Jitter (`src/components/TripMap.tsx`):** Updated `computeRouteBearing` to look ahead along the route polyline using a minimum `0.0001°` (~11 m) delta and preserve the last valid heading via `lastBearingRef`.
- **Simulation Initialization Race (`src/hooks/useSimulationTicker.ts`, `supabase/migrations/0050_allow_participants_init_simulated_trip.sql`):** Prevented `routePoints` reference changes from canceling `readyLegKey` and authorized assigned participants to initialize active simulated legs.
- **Dispatch V2 & Sweeper Parity (`supabase/migrations/0043`–`0045`):** Implemented expanding radius waves (`3km → 5km → 10km → 25km`), consistent `20s` offer TTL, and fixed `request_status_logs` columns, `a.driver_id IS NOT NULL`, priority categories, and `NO_AMBULANCE_AVAILABLE` JSON shape.

### Verified
- `npm test` + all 5 `node --test` suites: **41/41 passed**
- `npx tsc --noEmit`: **0 errors**
- `git diff --check`: **clean**
- `npx expo export --platform web`: **succeeded**
- Manual emulator verification of the complete journey (Phase 98 APK) confirmed by user prior to v1.1.0 tag.
