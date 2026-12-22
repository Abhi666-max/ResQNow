# System Architecture — ResQNow

- **Client (`src/`):** Expo SDK 58 + Expo Router (`(auth)`, `(patient)`, `(driver)`, `(admin)`), Zustand (`authStore`), TanStack Query, NativeWind v4, Reanimated, and `@maplibre/maplibre-react-native` (OpenFreeMap tiles).
- **Backend (`supabase/`):**
  - **PostgreSQL + PostGIS:** Core schema, spatial indexes (`GIST`), atomic `SECURITY DEFINER` RPCs (`0001`–`0012`).
  - **Realtime:** `postgres_changes` on `emergency_requests`, `ambulances`, and `dispatch_offers`.
  - **Edge Functions:** `get-route-eta` (JWT-verified, ORS → OSRM → Haversine fallback, server-side `init_simulated_trip` via `SUPABASE_SERVICE_ROLE_KEY`).
