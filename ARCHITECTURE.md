# ResQNow — System Architecture

## 1. High-Level Architecture Overview

ResQNow uses a **serverless, geospatial-first, event-driven architecture** built around a single Android mobile client (React Native + Expo) and a managed PostgreSQL/PostGIS backend (Supabase), supplemented by open-source mapping and routing services.

```
┌─────────────────────────────────────────────────────────────────────────┐
│                     ANDROID MOBILE APP (Single APK)                     │
│               React Native + Expo + TypeScript + Expo Router            │
│  ┌─────────────────┐  ┌──────────────────────┐  ┌────────────────────┐  │
│  │  Patient UI     │  │  Driver UI           │  │  Admin & Sim UI    │  │
│  │  - 1-Tap SOS    │  │  - Availability      │  │  - Live Fleet Map  │  │
│  │  - Live Map     │  │  - Trip State Machine│  │  - Sim Controller  │  │
│  │  - Dynamic ETA  │  │  - GPS Broadcaster   │  │  - Request Monitor │  │
│  └────────┬────────┘  └──────────┬───────────┘  └─────────┬──────────┘  │
│           └──────────────────────┼────────────────────────┘             │
│                                  │                                      │
│  ┌───────────────────────────────▼───────────────────────────────────┐  │
│  │  Core Client Layer: Zustand + TanStack Query + Global Sim Ticker  │  │
│  │  MapLibre GL Native (Vector Maps) + Expo Location (GPS)           │  └─┐
└──────────────────────────────────┬────────────────────────────────────┘  │
                                   │ HTTPS / WSS                           │
        ┌──────────────────────────▼──────────────────────────┐            │
        │                 SUPABASE (Free Tier)                │            │
        │  ┌───────────────┐  ┌────────────┐  ┌────────────┐  │            │
        │  │ Supabase Auth │  │  Realtime  │  │Edge Funcs  │  │            │
        │  │ (JWT + Roles) │  │ (WSS Push) │  │(Deno/TS)   │◄─┼────────────┘
        │  └───────┬───────┘  └─────▲──────┘  └─────┬──────┘  │  OSRM / ORS
        │          │                │               │         │  Route Fetch
        │  ┌───────▼────────────────┴───────────────▼──────┐  │
        │  │         PostgreSQL 15+ & PostGIS              │  │
        │  │  - create_and_dispatch_request (SKIP LOCKED)  │  │
        │  │  - Strict RLS + Role-Locked Triggers          │  │
        │  │  - Spatial Indexes (GIST) + simulation_trips  │  │
        │  └───────────────────────────────────────────────┘  │
        └─────────────────────────────────────────────────────┘
                                   │
                    ┌──────────────▼──────────────┐
                    │  External Free-Tier APIs    │
                    │  - OpenFreeMap (Tiles)      │
                    │  - OpenRouteService / OSRM  │
                    │  - Nominatim (Geocoding)    │
                    └─────────────────────────────┘
```

---

## 2. Technology Stack & ₹0 Validation

| Layer | Technology | Required? | Free Option & Known Limitations | Fallback |
|---|---|---|---|---|
| **Mobile** | React Native + Expo (SDK 52+) + TypeScript + Expo Router | Yes | 100% open-source, ₹0. Native modules require Expo Development Build (not Expo Go). | N/A (core framework) |
| **UI & Motion** | NativeWind v4 + React Native Reanimated | Yes | 100% open-source, ₹0. | Standard React Native `StyleSheet` if NativeWind config issues arise |
| **State** | Zustand + TanStack Query | Yes | 100% open-source, ₹0. | React Context (not needed) |
| **Maps** | `@maplibre/maplibre-react-native` + OpenFreeMap | Yes | 100% open-source, ₹0, no credit card. OpenFreeMap is a free public service without commercial SLA (`VERIFY BEFORE IMPLEMENTATION`: confirm style URL uptime). | MapTiler Free Tier (`VERIFY BEFORE IMPLEMENTATION`) or Carto raster tiles |
| **Routing & ETA** | OpenRouteService (via Edge Function) | Yes | Free tier (2,000 req/day, 40 req/min, no credit card — `VERIFY BEFORE IMPLEMENTATION` before demo). | **OSRM** public demo server (`router.project-osrm.org`, best-effort, no SLA) → **Haversine** + 30 km/h urban factor |
| **Geocoding** | Nominatim (OSM) | Optional | Free, strict 1 req/sec limit, requires custom `User-Agent` (`VERIFY BEFORE IMPLEMENTATION`). | Display raw GPS coordinates (`lat, lng`) if unavailable |
| **Backend** | Supabase (Postgres + PostGIS + Auth + Realtime + Edge Functions) | Yes | Free tier: 500 MB DB, 200 concurrent Realtime connections, 500K Edge Function calls/mo, **pauses after 7 days inactivity** (`VERIFY BEFORE IMPLEMENTATION`). | Keep-alive ping during demo week; local Supabase CLI for dev |
| **Android Builds** | Local Android Gradle (`npx expo run:android` / `assembleRelease`) | Yes | 100% free, fast, no cloud queue. Requires local Android Studio + SDK. | EAS Build Free Tier (limited monthly builds + queue wait — `VERIFY BEFORE IMPLEMENTATION`) |
| **Admin Web** | Next.js | Optional | Deferred to Phase 5/6 stretch goal; Admin UI lives inside the Android APK first. | In-app Admin Fleet Command |

---

## 3. Application Modules (Inside the Single Android App)

1. **Auth & Role Gate (`(auth)`):**
   - Login / Register screens (`register` always creates `patient` role via DB trigger).
   - Fetches `profiles.role` and routes strictly to `(patient)`, `(driver)`, or `(admin)`.
   - Includes a **Demo Quick-Switch** helper using pre-seeded Supabase Auth accounts (`patient@resqnow.demo`, `driver@resqnow.demo`, `admin@resqnow.demo`)—never bypassing JWT/RLS.
2. **Patient Module (`(patient)`):**
   - `HomeMapScreen`: MapLibre map centered on user GPS, nearby available ambulance summary (anonymized ~110m precision via `get_nearby_ambulance_summary`), emergency type chips, one-tap SOS button.
   - `TrackingScreen`: Active trip view with RLS-scoped live ambulance marker, route polyline, dynamic ETA card, driver/vehicle info, status stepper, and pre-arrival cancel option.
3. **Driver Module (`(driver)`):**
   - `DriverConsoleScreen`: `Online / Offline` toggle (`set_driver_availability`), foreground GPS broadcaster (`update_ambulance_location` every 4s), incoming dispatch card with **Start En Route** and **Reject** (`reject_assigned_request`) actions, and trip progression (`en_route` → `arrived` → `in_transit` → `completed`).
4. **Admin & Simulation Module (`(admin)`):**
   - `FleetDashboardScreen`: Live map of all real & simulated ambulances, active requests list, manual status override, and `Real` vs `Simulated` filter.
   - `SimulationControlPanel`: `Reset Demo Fleet` (`seed_simulated_fleet`), `Pause / Resume Simulation` toggle.

---

## 4. Core Data Flows

### 4.1 Unified Booking & Atomic Dispatch Flow
1. Patient taps **Request Ambulance** → calls `create_and_dispatch_request`.
2. Backend validates `auth.uid()`, coordinates, and checks for duplicate active requests.
3. Backend inserts `emergency_requests` (`status = 'requested'`) and atomically locks nearest eligible ambulance (`status = 'available'`, `is_active = true`, `driver_availability = 'online'` or `is_simulated = true`) within 25 km using `FOR UPDATE SKIP LOCKED`.
4. Ambulance becomes `'assigned'`, request becomes `'assigned'`, and `request_status_logs` records the transition.
5. If no eligible unit exists, request becomes `'no_ambulance'` and client displays a clear retry/emergency-108 fallback state.
6. Client transitions to `TrackingScreen` and calls `get-route-eta` for route polyline + ETA.

### 4.2 Route-Aware ETA & Polyline Flow
1. On assignment (and every 20 seconds or >150m movement during `en_route` / `in_transit`), client calls Supabase Edge Function `get-route-eta`.
2. Edge Function queries **OpenRouteService** (using server-side `ORS_API_KEY` secret) → falls back to **OSRM** → falls back to **Haversine** (30 km/h urban average).
3. Returns `{ distance_meters, duration_seconds, geometry_geojson, source }`.

### 4.3 Simulation Engine Architecture (Admin-Independent Demo Reliability)
**Why not an Admin-only client timer?** On a single phone or when switching roles from Admin to Patient, an Admin-screen `setInterval` would pause or unmount. And ₹0 serverless free tiers do not provide reliable 2.5-second background cron workers.

**Selected ₹0 Architecture — Database-Backed Waypoints + App-Level Idempotent Ticker:**
1. **Seeding (`seed_simulated_fleet`):** Admin taps **Reset Demo Fleet** once. DB places 4 simulated ambulances (`is_simulated = true`, `driver_availability = 'online'`, `status = 'available'`) around the venue.
2. **Route Initialization (`init_simulated_trip`):** As soon as a simulated ambulance is assigned (`emergency_requests.is_simulated = true`), the mobile client requests the route/ETA through the `get-route-eta` Edge Function. For simulated trips, the server-side `get-route-eta` Edge Function invokes `init_simulated_trip` using its authorized server-side (`service_role`) context to save the validated road waypoints into `simulation_trips`—the mobile client never calls `init_simulated_trip` directly.
3. **Foreground-Independent-of-Admin Stepping (`step_simulated_trip`):** A global `useSimulationTicker` hook mounted in the root `_layout.tsx` (active whenever *any* authenticated demo client—Patient or Admin—is in the foreground on an active simulated trip) calls `step_simulated_trip(request_id)` every **2.5 seconds**.
4. **Idempotency & Concurrency Guard:** `step_simulated_trip` checks `last_stepped_at <= now() - interval '2 seconds'` in PostgreSQL, so even if two devices (e.g., Patient phone + Admin laptop) are open simultaneously, the ambulance never double-steps.
5. **Known Limitation (Documented):** If *all* app instances are backgrounded or closed simultaneously, simulated movement pauses cleanly at `current_index` and resumes when reopened. For judging, the Patient tracking screen remains open in the foreground throughout the demo, guaranteeing continuous 2.5s road-following updates.
