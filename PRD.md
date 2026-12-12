# ResQNow — Product Requirements Document (PRD)

**Tagline:** One Tap. Smarter Emergency Response.  
**Event:** Product-A-Thon, Keystone School of Engineering (4 January 2027)  
**Target Platform:** Android-first Mobile Application (Single App, Role-Based Interfaces)  
**Developer & Budget:** Solo Developer | ₹0 Budget | ~24 Days (11 Dec 2026 – 4 Jan 2027)

---

## 1. Executive Summary & Problem Statement

In medical emergencies across urban and semi-urban India, every minute of delay significantly reduces survival rates. Traditional ambulance booking relies on fragmented phone calls, manual address explanation, lack of real-time vehicle visibility, and uncoordinated dispatch—often resulting in delayed arrivals, double-dispatched or unavailable units, and high anxiety for patients and families.

**ResQNow** is a smart ambulance booking and emergency response platform inspired by the one-tap simplicity of ride-hailing apps (Uber/Ola), purpose-built for emergency medical mobility. It unifies **Patients**, **Ambulance Drivers**, and **Fleet Administrators** into a single Android application backed by geospatial PostGIS dispatch, route-aware ETAs, and real-time GPS tracking.

> **Prototype Disclaimer:** ResQNow is a hackathon prototype built for Product-A-Thon. It includes a clearly labeled **Simulated Fleet Mode** (`is_simulated = true`) for reliable live judging and does not replace official national emergency services (e.g., 108 / 112).

---

## 2. Goals & Non-Goals

### 2.1 Goals (In Scope for 4 Jan 2027)
1. **One-Tap Emergency Booking:** Patients trigger an emergency request in ≤ 2 taps using live GPS coordinates, with optional emergency type selection (`cardiac`, `trauma`, `maternity`, `general`) and notes.
2. **Intelligent Geospatial Dispatch:** Automatic selection of the nearest eligible available ambulance using PostGIS spatial indexing and atomic database locking (`FOR UPDATE SKIP LOCKED`) via `create_and_dispatch_request` to prevent double booking.
3. **Route-Aware Dynamic ETA:** Real road-network routing and ETA calculation updating dynamically as the ambulance approaches, with automatic fallbacks.
4. **Live Tracking Experience:** Privacy-scoped real-time ambulance location updates on an interactive vector map for the requesting Patient and Admin.
5. **Role-Based Single Android App:** Secure, role-gated experiences for **Patient**, **Driver**, and **Admin** within one APK.
6. **Admin-Independent Simulated Fleet Engine:** Built-in, clearly separated simulated ambulance fleet (`is_simulated = true`) that moves along real road coordinates in `simulation_trips` even after switching away from the Admin screen.

### 2.2 Non-Goals (Out of Scope for ₹0 / 24-Day Hackathon)
- Paid SMS/Voice OTP gateways (use Supabase Email/Password + pre-seeded demo role accounts).
- In-app payment gateway integration (Razorpay/Stripe).
- Hospital bed-availability API integrations (curated static hospital pins are sufficient).
- iOS App Store / Google Play Store production publishing (deliver signed Android APK + live device demo).

---

## 3. User Personas & Role-Based Interfaces

### 3.1 Patient (Emergency Requester / Bystander)
- **Needs:** Instant GPS lock, high-contrast SOS button, immediate confirmation, live ambulance ETA and movement for their own assigned ambulance, and ability to cancel before arrival (`assigned` or `en_route`).

### 3.2 Ambulance Driver
- **Needs:** `Online / Offline` availability toggle (`set_driver_availability`), incoming dispatch alert with pickup coordinates & emergency type, **Start En Route** (`en_route`) or **Reject** (`reject_assigned_request` triggering automatic re-dispatch), one-tap progression (`en_route` → `arrived` → `in_transit` → `completed`), and foreground GPS broadcasting (`update_ambulance_location`).

### 3.3 Fleet Admin / Dispatcher
- **Needs:** Live fleet overview map (all ambulances + active requests), `Real` vs `Simulated` filters, **Reset Demo Fleet** (`seed_simulated_fleet`), pause/resume simulation, and manual override capability.

---

## 4. Core User Journeys

### Journey 1: Unified Patient Booking, Atomic Dispatch & Live Tracking
1. Patient opens ResQNow (authenticated as `patient`).
2. Home screen centers map on Patient's GPS location and displays anonymized nearby ambulance availability (~110m precision via `get_nearby_ambulance_summary`).
3. Patient taps **REQUEST AMBULANCE NOW** (with optional emergency type chip).
4. Backend invokes `create_and_dispatch_request`:
   - Validates user, coordinates, and checks for duplicate active requests.
   - Inserts `emergency_requests` (`status = 'requested'`).
   - Atomically locks the nearest eligible ambulance (`status = 'available'`, `is_active = true`, `driver_availability = 'online'` or `is_simulated = true`) using `FOR UPDATE SKIP LOCKED`.
   - Updates ambulance (`status = 'assigned'`) and request (`status = 'assigned'`).
   - If no ambulance is available within 25 km, sets `status = 'no_ambulance'` and displays a clear fallback prompt (including emergency 108/112 dial shortcut).
5. On assignment, Patient screen transitions to **Live Tracking**:
   - Fetches route polyline and initial ETA via `get-route-eta`.
   - Subscribes via RLS-scoped Supabase Realtime to their assigned ambulance's exact live GPS and request status (`assigned` → `en_route` → `arrived` → `in_transit` → `completed`).
   - Patient may cancel (`cancelled`) while status is `assigned` or `en_route`.

### Journey 2: Driver Availability, Rejection & Trip Execution
1. Driver logs in (`role = 'driver'`) and toggles availability to **Online** (`set_driver_availability(true)`), moving their ambulance from `'offline'` to `'available'` and starting foreground GPS updates.
2. When assigned a request (`status = 'assigned'`), Driver sees an immediate Realtime alert card:
   - **Accept & Start (`en_route`):** Advances trip via `advance_trip_status` and begins navigation to pickup.
   - **Reject (`reject_assigned_request`):** Releases the ambulance and atomically re-dispatches the request to the next nearest eligible ambulance (or marks `'no_ambulance'` if none exist).
3. Driver progresses through `en_route` → `arrived` → `in_transit` → `completed`.
4. Upon `completed` or `cancelled`, the ambulance returns to `'available'` **only** if `driver_availability = 'online'` (otherwise `'offline'`).

### Journey 3: Admin Fleet Monitoring & Reliable Hackathon Simulation
1. Admin logs in (`role = 'admin'`) and opens Fleet Command.
2. Taps **Reset Demo Fleet** (`seed_simulated_fleet`) to spawn 4 simulated ambulances (`SIM-ALS-01`, `SIM-BLS-02`, `SIM-ALS-03`, `SIM-ICU-04`) around the venue (`is_simulated = true`).
3. Presenter switches to Patient mode (or uses a second phone). When Patient taps SOS, `create_and_dispatch_request` assigns the nearest simulated unit, `init_simulated_trip` stores the road route in `simulation_trips`, and the app-level idempotent ticker (`step_simulated_trip`) moves the ambulance along the road every 2.5 seconds **without needing the Admin screen open**.

---

## 5. Functional Requirements

| ID | Module | Requirement | Priority |
|---|---|---|---|
| FR-01 | Auth & Roles | Email/password auth; `handle_new_user` trigger forces `role = 'patient'`; `driver`/`admin` provisioned out-of-band; strict role routing. | P0 |
| FR-02 | Patient | GPS permission + current location detection with manual pin-adjust fallback. | P0 |
| FR-03 | Patient | One-tap emergency booking via `create_and_dispatch_request` with duplicate-request guard. | P0 |
| FR-04 | Dispatch | PostGIS nearest-available-ambulance query with `FOR UPDATE SKIP LOCKED` preventing double booking. | P0 |
| FR-05 | Dispatch | Explicit `no_ambulance` outcome when no eligible unit is within 25 km, plus driver rejection re-dispatch (`reject_assigned_request`). | P0 |
| FR-06 | Routing/ETA | Route-aware polyline & ETA via Edge Function `get-route-eta` (OpenRouteService → OSRM → Haversine fallback). | P0 |
| FR-07 | Realtime | RLS-scoped Realtime updates so Patients track only their own assigned ambulance. | P0 |
| FR-08 | Driver | `Online / Offline` toggle (`set_driver_availability`), accept/reject dispatch, and strict state-machine progression (`advance_trip_status`). | P0 |
| FR-09 | Admin | Live fleet map + active requests list + `Real` vs `Simulated` filters + manual override. | P0 |
| FR-10 | Simulation | Database-backed `simulation_trips` + idempotent `step_simulated_trip` ticker independent of Admin screen. | P0 |
| FR-11 | Data Separation | Visual `SIMULATED` badges and `is_simulated` flags on all simulated units and requests. | P0 |
| FR-12 | Patient | Emergency type selector (`cardiac`, `trauma`, `maternity`, `general`) and optional notes. | P1 |
| FR-13 | Admin Web | Optional Next.js web dashboard sharing the same Supabase backend. | P2 (Stretch) |

---

## 6. Non-Functional Requirements

- **Performance:** Map interaction at 60 FPS; booking-to-assignment latency < 2 seconds under normal network; GPS updates throttled to 3–5 seconds.
- **Reliability:** Graceful degradation on routing failure (OSRM → Haversine fallback); clear offline/retry banners.
- **Security:** Zero hardcoded secrets; RLS enforced on all tables; `SET search_path` on all `SECURITY DEFINER` RPCs; no client-side role self-assignment.
- **Usability:** Minimum `48dp` touch targets, daylight-readable contrast, Android hardware back-button support.
- **Cost:** Strictly ₹0 across all services, APIs, and tooling.

---

## 7. Hackathon Live Demonstration Plan (4 January 2027)

1. **Pre-Demo Setup (5 mins before pitch):**
   - Verify Supabase project is active and `ORS_API_KEY` is configured in Edge Function secrets.
   - In Admin mode, tap **Reset Demo Fleet** (`seed_simulated_fleet`) around Keystone School of Engineering campus.
2. **Live Demo Flow (3–4 minutes):**
   - **Act 1 (Patient):** Switch to Patient account. Show live GPS lock and anonymized nearby availability. Tap **Request Ambulance** (One Tap).
   - **Act 2 (Atomic Dispatch & Live Road Movement):** Show instant assignment of nearest unit (`SIM-ALS-01`), route polyline, dynamic ETA, and smooth road-following movement driven by `simulation_trips` + `step_simulated_trip` (works on a single phone!).
   - **Act 3 (Driver / Concurrency):** Demonstrate trip progression (`assigned` → `en_route` → `arrived` → `in_transit` → `completed`) and explain `FOR UPDATE SKIP LOCKED` + `is_simulated` separation.
