# Database Schema & Migrations (`0001`–`0012`)

## Core Tables
- `public.profiles` — User profile & immutable `role` (`patient`, `driver`, `admin`).
- `public.ambulances` — Fleet units, `GEOGRAPHY(POINT, 4326)`, `vehicle_type`, `status`, `driver_availability`, `is_simulated`.
- `public.emergency_requests` — SOS requests, pickup/hospital coordinates, `status`, `is_simulated`.
- `public.request_status_logs` — Audit log of request status transitions.
- `public.simulation_trips` — Stored route waypoints and step index for simulated trips.
- `public.hospitals` — Verified hospital branches, `GEOGRAPHY(POINT, 4326)`, `capabilities TEXT[]`, `verification_status`.
- `public.dispatch_offers` — Driver offers (`pending`, `accepted`, `rejected`, `expired`, `cancelled`) with 20s TTL and partial unique indexes.
- `public.dispatch_offer_events` — Append-only offer event history.

## Migrations
`0001_init_postgis_schema.sql` → `0002_rls_and_grants.sql` → `0003_dispatch_and_rpcs.sql` → `0004_simulated_only_dispatch.sql` → `0005_allow_new_request_after_arrived.sql` → `0006_exclude_arrived_from_active_index.sql` → `0007_simulated_hospital_transit.sql` → `0008_suitability_dispatch.sql` → `0009_hospitals_and_matching.sql` → `0010_cleanup_abandoned_arrived_requests.sql` → `0011_enforce_en_route_before_arrived.sql` → `0012_driver_offers_and_acceptance.sql`.
