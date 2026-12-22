# Data Protection & Security Summary

- **Transport & Storage:** All client-backend communication uses HTTPS/WSS via Supabase. Sessions are persisted on-device using `expo-secure-store`.
- **Row Level Security (RLS):** `ENABLE` + `FORCE ROW LEVEL SECURITY` is enforced on all application tables (`profiles`, `ambulances`, `emergency_requests`, `request_status_logs`, `simulation_trips`, `hospitals`, `dispatch_offers`, `dispatch_offer_events`).
- **Location Privacy:** `get_nearby_ambulance_summary` rounds coordinates (~110m) and omits driver PII. Exact ambulance coordinates are visible only to the assigned patient, owning driver, and admins.
- **Privilege Escalation Prevention:** `handle_new_user()` defaults all sign-ups to `'patient'`; `prevent_profile_role_change()` (`SECURITY INVOKER`) and column-level `UPDATE` grants block client-side role changes.
- **Secret Isolation:** Only `EXPO_PUBLIC_SUPABASE_URL` and `EXPO_PUBLIC_SUPABASE_ANON_KEY` exist in the mobile client. `SUPABASE_SERVICE_ROLE_KEY` and `ORS_API_KEY` are stored exclusively in Supabase Edge Function secrets.
