# ResQNow — Database Design, RPC Contracts & Security (PostgreSQL + PostGIS)

## 1. Extensions & Core Security Principles

- **PostGIS (`postgis`):** Enabled in `extensions` schema for accurate spherical distance calculations (`GEOGRAPHY(POINT, 4326)` in meters) and GIST spatial indexing.
- **Row-Level Security (RLS):** Enabled and forced on **all** application tables (`profiles`, `ambulances`, `emergency_requests`, `request_status_logs`, `simulation_trips`).
- **Role-Escalation Prevention:**
  - Users **cannot** set or update their own `role`. New sign-ups are automatically assigned `role = 'patient'` via an `AFTER INSERT ON auth.users` database trigger (`handle_new_user`), ignoring client metadata.
  - Direct `INSERT` and `DELETE` on `profiles` are revoked from `authenticated` and `anon`, and column-level `UPDATE (id, role, created_at)` is revoked from `authenticated` and `anon`.
  - A `BEFORE UPDATE` trigger (`prevent_profile_role_change`) enforces role immutability at the database level by rejecting any `NEW.role IS DISTINCT FROM OLD.role` unless executed by `postgres` / `service_role`.
  - **Admin & Driver Provisioning:** `admin` and `driver` accounts (including demo accounts) are provisioned **out-of-band** only via `supabase/seed.sql` or Supabase Dashboard SQL Editor running as `postgres` / `service_role`—never via client sign-up.
- **RPC Hardening:** Every `SECURITY DEFINER` RPC declares `SET search_path = public, extensions, pg_temp`, revokes `EXECUTE` from `PUBLIC` and `anon`, and grants `EXECUTE` strictly to `authenticated`.
- **Simulated Data Isolation:** Both `ambulances` and `emergency_requests` carry `is_simulated BOOLEAN NOT NULL DEFAULT false`.
- **Atomic Dispatch:** Nearest-ambulance assignment executes inside `create_and_dispatch_request` using `FOR UPDATE SKIP LOCKED`.

---

## 2. Unified Status Model

### 2.1 Driver Availability (`ambulances.driver_availability`)
- `'online'` | `'offline'` (Simulated units are always `'online'` when active).

### 2.2 Ambulance Status (`ambulances.status`)
- `'offline'` — Driver is offline or unit is inactive; ineligible for dispatch.
- `'available'` — Driver is online and unit is free for dispatch.
- `'assigned'` — Locked to an active request; awaiting driver trip start.
- `'en_route'` — Driver is heading to patient pickup.
- `'arrived'` — Driver has arrived at pickup location.
- `'in_transit'` — Patient is onboard; heading to hospital.

> **Invariant:** An ambulance can **only** transition to `'available'` when `driver_availability = 'online'` (or `is_simulated = true`). If a driver toggles offline mid-trip, `driver_availability` becomes `'offline'` immediately, and upon trip completion/cancellation the ambulance transitions to `'offline'` rather than `'available'`.

### 2.3 Emergency Request Status (`emergency_requests.status`)
- `'requested'` → `'assigned'` | `'no_ambulance'`
- `'assigned'` → `'en_route'` | `'cancelled'` (on driver rejection, `request_status_logs` records `to_status = 'rejected'` while the same request immediately transitions to `'assigned'` with a new ambulance or `'no_ambulance'`)
- `'en_route'` → `'arrived'` | `'cancelled'`
- `'arrived'` → `'in_transit'`
- `'in_transit'` → `'completed'`
- **Terminal states on `emergency_requests`:** `'completed'`, `'cancelled'`, `'no_ambulance'`. (`'rejected'` is an audit event in `request_status_logs`, never a terminal state on `emergency_requests`.)

---

## 3. Schema Definition

### 3.1 `profiles`
- `id` `UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE`
- `role` `TEXT NOT NULL CHECK (role IN ('patient', 'driver', 'admin')) DEFAULT 'patient'`
- `full_name` `TEXT NOT NULL`
- `phone` `TEXT`
- `created_at` `TIMESTAMPTZ NOT NULL DEFAULT now()`
- `updated_at` `TIMESTAMPTZ NOT NULL DEFAULT now()`

### 3.2 `ambulances`
- `id` `UUID PRIMARY KEY DEFAULT gen_random_uuid()`
- `driver_id` `UUID UNIQUE REFERENCES profiles(id) ON DELETE SET NULL` (NULL for simulated units)
- `vehicle_number` `TEXT NOT NULL UNIQUE`
- `vehicle_type` `TEXT NOT NULL CHECK (vehicle_type IN ('BLS', 'ALS', 'ICU')) DEFAULT 'ALS'`
- `driver_name` `TEXT NOT NULL`
- `driver_availability` `TEXT NOT NULL CHECK (driver_availability IN ('online', 'offline')) DEFAULT 'offline'`
- `status` `TEXT NOT NULL CHECK (status IN ('offline', 'available', 'assigned', 'en_route', 'arrived', 'in_transit')) DEFAULT 'offline'`
- `location` `GEOGRAPHY(POINT, 4326) NOT NULL`
- `lat` `DOUBLE PRECISION NOT NULL`
- `lng` `DOUBLE PRECISION NOT NULL`
- `heading` `DOUBLE PRECISION NOT NULL DEFAULT 0`
- `is_simulated` `BOOLEAN NOT NULL DEFAULT false`
- `is_active` `BOOLEAN NOT NULL DEFAULT true`
- `last_location_at` `TIMESTAMPTZ NOT NULL DEFAULT now()`
- `created_at` `TIMESTAMPTZ NOT NULL DEFAULT now()`

### 3.3 `emergency_requests`
- `id` `UUID PRIMARY KEY DEFAULT gen_random_uuid()`
- `patient_id` `UUID NOT NULL REFERENCES profiles(id) ON DELETE CASCADE`
- `ambulance_id` `UUID REFERENCES ambulances(id) ON DELETE SET NULL`
- `status` `TEXT NOT NULL CHECK (status IN ('requested', 'assigned', 'en_route', 'arrived', 'in_transit', 'completed', 'cancelled', 'no_ambulance')) DEFAULT 'requested'`
- `emergency_type` `TEXT NOT NULL CHECK (emergency_type IN ('cardiac', 'trauma', 'maternity', 'general')) DEFAULT 'general'`
- `notes` `TEXT`
- `pickup_location` `GEOGRAPHY(POINT, 4326) NOT NULL`
- `pickup_lat` `DOUBLE PRECISION NOT NULL`
- `pickup_lng` `DOUBLE PRECISION NOT NULL`
- `pickup_address` `TEXT`
- `initial_eta_seconds` `INTEGER`
- `current_eta_seconds` `INTEGER`
- `distance_meters` `INTEGER`
- `is_simulated` `BOOLEAN NOT NULL DEFAULT false`
- `requested_at` `TIMESTAMPTZ NOT NULL DEFAULT now()`
- `assigned_at` `TIMESTAMPTZ`
- `en_route_at` `TIMESTAMPTZ`
- `arrived_at` `TIMESTAMPTZ`
- `in_transit_at` `TIMESTAMPTZ`
- `completed_at` `TIMESTAMPTZ`
- `cancelled_at` `TIMESTAMPTZ`

### 3.4 `request_status_logs`
- `id` `UUID PRIMARY KEY DEFAULT gen_random_uuid()`
- `request_id` `UUID NOT NULL REFERENCES emergency_requests(id) ON DELETE CASCADE`
- `from_status` `TEXT`
- `to_status` `TEXT NOT NULL`
- `actor_id` `UUID REFERENCES profiles(id) ON DELETE SET NULL`
- `reason` `TEXT`
- `created_at` `TIMESTAMPTZ NOT NULL DEFAULT now()`

### 3.5 `simulation_trips`
Stores pre-computed road route waypoints for active simulated requests so any foreground demo client (Patient or Admin) can step the simulation idempotently without keeping the Admin screen open.
- `request_id` `UUID PRIMARY KEY REFERENCES emergency_requests(id) ON DELETE CASCADE`
- `ambulance_id` `UUID NOT NULL REFERENCES ambulances(id) ON DELETE CASCADE`
- `route_points` `JSONB NOT NULL` (array of `[lng, lat]` coordinates from ORS/OSRM/Haversine)
- `current_index` `INTEGER NOT NULL DEFAULT 0`
- `total_steps` `INTEGER NOT NULL`
- `is_paused` `BOOLEAN NOT NULL DEFAULT false`
- `last_stepped_at` `TIMESTAMPTZ NOT NULL DEFAULT now()`

---

## 4. Spatial & Performance Indexes

```sql
CREATE INDEX idx_ambulances_location_gist
  ON ambulances USING GIST (location);

CREATE INDEX idx_ambulances_available
  ON ambulances (status, is_active, driver_availability, is_simulated)
  WHERE status = 'available' AND is_active = true;

CREATE UNIQUE INDEX uq_requests_patient_active
  ON emergency_requests (patient_id)
  WHERE status IN (
    'requested',
    'assigned',
    'en_route',
    'arrived',
    'in_transit'
  );

CREATE INDEX idx_requests_ambulance_active
  ON emergency_requests (ambulance_id, status)
  WHERE status IN ('assigned', 'en_route', 'arrived', 'in_transit');
```

---

## 5. Complete Database RPC Contract

All RPCs below use `SECURITY DEFINER SET search_path = public, extensions, pg_temp` and are granted only to `authenticated`.

### 5.0 `get_my_role()` (RLS & RPC Helper)
- **Parameters:** None
- **Output:** `TEXT` (`'patient' | 'driver' | 'admin' | NULL`)
- **Security:** `SECURITY DEFINER STABLE SET search_path = public, pg_temp`; `REVOKE EXECUTE FROM PUBLIC, anon`; `GRANT EXECUTE TO authenticated`.
- **Logic:** Reads `role` from `profiles WHERE id = auth.uid()`.

### 5.1 `create_and_dispatch_request`
- **Parameters:** `p_lat DOUBLE PRECISION`, `p_lng DOUBLE PRECISION`, `p_emergency_type TEXT DEFAULT 'general'`, `p_notes TEXT DEFAULT NULL`, `p_pickup_address TEXT DEFAULT NULL`, `p_prefer_simulated BOOLEAN DEFAULT false`
- **Output (`JSONB`):** `{ success: boolean, assigned: boolean, request_id: uuid | null, ambulance_id: uuid | null, status: text, distance_meters: int | null, is_simulated: boolean, reason: text | null }`
- **Allowed Callers:** `patient` or `admin` (checked via `get_my_role()`).
- **Validation & Concurrency Protection:**
  - Validates lat/lng bounds (`p_lat BETWEEN -90 AND 90`, `p_lng BETWEEN -180 AND 180`) and `p_emergency_type`.
  - Acquires `PERFORM pg_advisory_xact_lock(hashtext(auth.uid()::text))` and relies on `uq_requests_patient_active` at the database level. If an active request already exists or a `unique_violation` (`SQLSTATE 23505`) occurs under concurrent calls, catches it and returns `{ success: false, assigned: false, request_id: existing_id, status: existing_status, reason: 'DUPLICATE_ACTIVE_REQUEST' }` without creating a second booking.
- **Records Modified:** Inserts `emergency_requests`; locks & updates 1 `ambulances` row (`status = 'assigned'`) via `FOR UPDATE SKIP LOCKED` where `status = 'available' AND is_active = true AND (driver_availability = 'online' OR is_simulated = true) AND ST_DWithin(location, pickup_point, 25000)` ordered by `(is_simulated = p_prefer_simulated) DESC, location <-> pickup_point`; inserts `request_status_logs`.
- **On Failure / No Availability:** If no eligible ambulance exists within 25 km, sets `emergency_requests.status = 'no_ambulance'` and returns `{ success: true, assigned: false, status: 'no_ambulance', reason: 'NO_AMBULANCE_AVAILABLE' }`.

### 5.2 `advance_trip_status`
- **Parameters:** `p_request_id UUID`, `p_next_status TEXT`
- **Output (`JSONB`):** `{ success: boolean, request_id: uuid, status: text, ambulance_status: text }`
- **Allowed Callers & Transition Matrix:**
  - `assigned -> en_route`, `en_route -> arrived`, `arrived -> in_transit`, `in_transit -> completed`: **Assigned Driver** (`ambulances.driver_id = auth.uid()`) or **Admin** (for simulated units or override).
  - `assigned -> cancelled`, `en_route -> cancelled`: **Requesting Patient** (`emergency_requests.patient_id = auth.uid()`) or **Admin**. Patients cannot cancel once `arrived` or `in_transit`.
- **Records Modified:** Updates `emergency_requests.status` + timestamp; updates `ambulances.status` (`en_route` / `arrived` / `in_transit`, or on `completed`/`cancelled`: `'available'` if `driver_availability = 'online'` or `is_simulated = true`, else `'offline'`); inserts `request_status_logs`.
- **On Failure:** Raises exception (`INVALID_TRANSITION` or `UNAUTHORIZED`) and rolls back atomically.

### 5.3 `reject_assigned_request`
- **Parameters:** `p_request_id UUID`, `p_reason TEXT DEFAULT NULL`
- **Output (`JSONB`):** `{ success: boolean, reassigned: boolean, new_ambulance_id: uuid | null, status: text }`
- **Allowed Callers:** **Assigned Driver** (`ambulances.driver_id = auth.uid()`) or **Admin**. Only valid when `emergency_requests.status = 'assigned'`.
- **Records Modified:** Releases rejecting ambulance (`status = 'available'` if `driver_availability = 'online'`, else `'offline'`); logs `assigned -> rejected` in `request_status_logs`; immediately queries next nearest eligible ambulance (`status = 'available' AND is_active = true AND (driver_availability = 'online' OR is_simulated = true) AND ST_DWithin(location, pickup_location, 25000) AND id <> v_rejected_ambulance_id`) with `FOR UPDATE SKIP LOCKED`; if found, assigns it (`status = 'assigned'`) and logs `rejected -> assigned`, else marks the same request `'no_ambulance'` and logs `rejected -> no_ambulance`.

### 5.4 `set_driver_availability`
- **Parameters:** `p_is_online BOOLEAN`
- **Output (`JSONB`):** `{ success: boolean, driver_availability: text, ambulance_status: text }`
- **Allowed Callers:** `driver` owning the linked `ambulances` row (`driver_id = auth.uid()`).
- **Records Modified:** Sets `driver_availability = 'online' | 'offline'`. If ambulance is idle (`status IN ('offline', 'available')`), updates `status` accordingly. If on an active trip, keeps trip status intact until completion.

### 5.5 `update_ambulance_location`
- **Parameters:** `p_ambulance_id UUID`, `p_lat DOUBLE PRECISION`, `p_lng DOUBLE PRECISION`, `p_heading DOUBLE PRECISION DEFAULT 0`
- **Output (`JSONB`):** `{ success: boolean }`
- **Allowed Callers:** Assigned `driver_id = auth.uid()` or `admin`.
- **Validation:** Lat/lng bounds check. Updates `location`, `lat`, `lng`, `heading`, `last_location_at`.

### 5.6 `get_nearby_ambulance_summary`
- **Parameters:** `p_lat DOUBLE PRECISION`, `p_lng DOUBLE PRECISION`, `p_radius_meters INTEGER DEFAULT 25000`
- **Output (`TABLE`):** `(approx_lat DOUBLE PRECISION, approx_lng DOUBLE PRECISION, vehicle_type TEXT, is_simulated BOOLEAN, distance_meters INTEGER)`
- **Allowed Callers:** Any `authenticated` user.
- **Privacy:** Rounds coordinates to 3 decimal places (~110m) and omits `id`, `driver_id`, `driver_name`, and `vehicle_number`.

### 5.7 `seed_simulated_fleet`
- **Parameters:** `p_center_lat DOUBLE PRECISION`, `p_center_lng DOUBLE PRECISION`
- **Output (`JSONB`):** `{ success: boolean, seeded_count: integer }`
- **Allowed Callers:** `admin` only (`get_my_role() = 'admin'`).
- **Records Modified:** Cancels any active `is_simulated = true` `emergency_requests` & clears `simulation_trips`; upserts 4 simulated ambulances (`SIM-ALS-01`, `SIM-BLS-02`, `SIM-ALS-03`, `SIM-ICU-04`) at realistic offsets (1.2 km–5.5 km) around `(p_center_lat, p_center_lng)` with `is_simulated = true`, `driver_availability = 'online'`, `status = 'available'`.

### 5.8 `init_simulated_trip` & `step_simulated_trip`

#### `init_simulated_trip(p_request_id UUID, p_route_points JSONB)`
- **Allowed Callers:** Trusted **Admin** (`get_my_role() = 'admin'`) or **server-authorized `service_role`** (e.g., populated server-side by the `get-route-eta` Edge Function). Normal patients cannot call this RPC to inject or alter waypoints.
- **Validation:**
  - Verifies `emergency_requests.is_simulated = true` and `status IN ('assigned', 'en_route')`.
  - Validates `jsonb_typeof(p_route_points) = 'array'` with `jsonb_array_length(p_route_points) BETWEEN 2 AND 500`.
  - Validates every waypoint is a 2-element numeric JSON array `[lng, lat]` with `lng BETWEEN -180 AND 180` and `lat BETWEEN -90 AND 90`; rejects malformed coordinates with `INVALID_ROUTE_POINTS`.
- **Duplicate / Overwrite Protection:** Inserts with `ON CONFLICT (request_id) DO NOTHING`; if a row already exists, does not overwrite and returns `{ success: false, reason: 'ALREADY_INITIALIZED' }`.

#### `step_simulated_trip(p_request_id UUID)`
- **Allowed Callers:** `admin` or the requesting `patient` (`emergency_requests.patient_id = auth.uid()`) **only** when `emergency_requests.is_simulated = true`.
- **Concurrency & State Guards:**
  - Acquires `SELECT ... FROM simulation_trips WHERE request_id = p_request_id FOR UPDATE` **before** checking or updating `last_stepped_at`.
  - Verifies `is_paused = false` and verifies the associated `emergency_requests` row has `is_simulated = true` and `status IN ('assigned', 'en_route')` (preventing `completed`, `cancelled`, `no_ambulance`, or `arrived`/`in_transit` requests from being stepped; returns `{ success: false, stepped: false, reason: 'TRIP_NOT_ACTIVE' }`).
  - Checks `last_stepped_at <= now() - interval '2 seconds'`; if another client stepped within 2 seconds, returns `{ success: true, stepped: false, reason: 'THROTTLED' }` without advancing `current_index`.
- **Execution & Stop Condition:** Advances `current_index` by 1, updates simulated `ambulances.location` / `lat` / `lng` / `heading` / `last_location_at`, transitions `assigned -> en_route` on step 1, and **stops automatic simulation at `'arrived'`** (`en_route -> arrived` on the final waypoint). Subsequent progression (`arrived -> in_transit -> completed`) must be explicitly triggered by Driver or Admin via `advance_trip_status`.

---

## 6. Row-Level Security (RLS) & Privacy Policy

Direct `INSERT`, `UPDATE`, and `DELETE` from client SDKs are denied on transactional tables; mutations flow through validated RPCs above.

| Table | `SELECT` Policy | `INSERT / UPDATE / DELETE` |
|---|---|---|
| `profiles` | `id = auth.uid()` OR `get_my_role() = 'admin'` | Trigger-created on sign-up (`role = 'patient'`); `INSERT`/`DELETE` revoked from `authenticated`/`anon`; `UPDATE` own `full_name`/`phone` only (`id`, `role`, `created_at` revoked + `prevent_profile_role_change` trigger). |
| `ambulances` | `driver_id = auth.uid()` OR `get_my_role() = 'admin'` OR (`id` is assigned to an active `emergency_requests` row where `patient_id = auth.uid()`) | Mutations via `set_driver_availability`, `update_ambulance_location`, `seed_simulated_fleet`, or `admin` only. |
| `emergency_requests` | `patient_id = auth.uid()` OR assigned ambulance's `driver_id = auth.uid()` OR `get_my_role() = 'admin'` | Mutations via `create_and_dispatch_request`, `advance_trip_status`, `reject_assigned_request` only. |
| `request_status_logs` | Request's `patient_id`, assigned `driver_id`, or `admin` | `SECURITY DEFINER` RPCs only. |
| `simulation_trips` | Request's `patient_id` (when `is_simulated = true`) or `admin` | `init_simulated_trip` / `step_simulated_trip` / `seed_simulated_fleet` only. |

### Realtime Privacy Guarantee
Supabase Realtime (`postgres_changes` on `ambulances` and `emergency_requests`) enforces RLS before broadcasting row payloads. Consequently:
- A **Patient** receives exact Realtime GPS updates **only** for the single ambulance currently assigned to their active request.
- A **Driver** receives Realtime updates **only** for their own ambulance and active assigned request.
- Unrelated users never receive exact live coordinates of other patients or drivers.
