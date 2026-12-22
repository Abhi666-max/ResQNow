# Environment Variables

## Mobile Client (`.env` — Git-ignored)
- `EXPO_PUBLIC_SUPABASE_URL` — Supabase project URL.
- `EXPO_PUBLIC_SUPABASE_ANON_KEY` — Supabase publishable/anon key.

## Supabase Edge Function Secrets (Server-Side Only)
- `SUPABASE_URL` (auto-provided by Supabase)
- `SUPABASE_ANON_KEY` (auto-provided by Supabase)
- `SUPABASE_SERVICE_ROLE_KEY` (auto-provided by Supabase; **never** in client `.env`)
- `ORS_API_KEY` (optional OpenRouteService key; falls back to OSRM → Haversine if unset)
