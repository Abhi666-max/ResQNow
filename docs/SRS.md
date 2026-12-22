# Software Requirements Specification (SRS) — ResQNow

## 1. Purpose
ResQNow is an Android-first smart ambulance booking and emergency response prototype with three roles: **Patient**, **Driver**, and **Admin**.

## 2. Functional Requirements
- **FR-1 Authentication & Role Routing:** Email/password auth via Supabase; `AuthNavigationGate` routes to `/(patient)`, `/(driver)`, or `/(admin)` based on `get_my_role()`.
- **FR-2 Pickup & Discovery:** Foreground GPS (`expo-location`) + manual/Keystone preset pickup selection; anonymized nearby ambulance summary (`get_nearby_ambulance_summary`).
- **FR-3 Suitability-Aware SOS Dispatch:** Patient selects `general`, `cardiac`, `trauma`, or `maternity` and triggers `create_and_dispatch_request` (`p_prefer_simulated = true`), creating a `requested` trip and a `pending` offer in `dispatch_offers`.
- **FR-4 Driver Offer & Acceptance:** Driver toggles Online/Offline (`set_driver_availability`), receives Realtime `dispatch_offers` with 20s TTL, and accepts (`accept_dispatch_offer`) or rejects (`reject_or_expire_dispatch_offer`).
- **FR-5 Live Tracking & Hospital Transit:** MapLibre live tracking with route trimming (`trimRouteFromPosition`), dynamic ETA/distance, `step_simulated_trip`, verified hospital matching (`select_hospital_for_request`), and `start_simulated_hospital_transit`.
- **FR-6 Admin Fleet Command:** Live fleet/request overview and `seed_simulated_fleet`.
