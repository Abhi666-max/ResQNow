# Deployment & Maintenance

- **Database Migrations:** Execute `supabase/migrations/0001` through `0012` in exact numerical order in **Supabase Dashboard → SQL Editor** (see `DEPLOYMENT_RUNBOOK.md`).
- **Edge Function:** Deploy `get-route-eta` with JWT verification enabled:
  ```powershell
  npx supabase functions deploy get-route-eta --project-ref acnqmqqkmcsvsaueryst --yes
  ```
- **Maintenance:** Never edit already-deployed migrations; create forward-only additive migrations. Keep `.env` out of Git.
