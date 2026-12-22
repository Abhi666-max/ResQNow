# API & Edge Functions

## RPCs (`public.*`)
- `get_my_role()`
- `get_nearby_ambulance_summary(p_lat, p_lng, p_radius_meters)`
- `create_and_dispatch_request(p_lat, p_lng, p_emergency_type, p_notes, p_pickup_address, p_prefer_simulated)`
- `accept_dispatch_offer(p_offer_id)`
- `reject_or_expire_dispatch_offer(p_offer_id, p_reason)`
- `advance_trip_status(p_request_id, p_next_status)`
- `reject_assigned_request(p_request_id, p_reason)`
- `set_driver_availability(p_is_online)`
- `update_ambulance_location(p_ambulance_id, p_lat, p_lng, p_heading)`
- `seed_simulated_fleet(p_center_lat, p_center_lng)`
- `init_simulated_trip(p_request_id, p_route_points)`
- `step_simulated_trip(p_request_id)`
- `select_hospital_for_request(p_request_id)`
- `start_simulated_hospital_transit(p_request_id, p_hospital_id, p_route_points)`

## Edge Function: `get-route-eta`
- **Path:** `supabase/functions/get-route-eta/index.ts`
- **Auth:** Requires valid Supabase JWT (`Authorization: Bearer <token>`).
- **Routing:** OpenRouteService (`ORS_API_KEY`) → OSRM → Haversine fallback.
- **Simulation Init:** Calls `init_simulated_trip` using `SUPABASE_SERVICE_ROLE_KEY` only after verifying caller ownership via `userClient`.
