# Known Limitations

1. **Simulated Prototype:** Uses simulated ambulances (`is_simulated = true`) and static hospital records; does not dispatch real ambulances or reflect live hospital bed availability.
2. **Hospital Entrance Verification:** Seeded hospital rows (`supabase/seed_hospitals.sql`) are marked `pending_verification` until exact branch entrance coordinates are visually confirmed.
3. **Account Deletion:** Self-service account deletion is not implemented in the mobile UI.
4. **In-App Driver Provisioning:** Driver (`role = 'driver'`) and Admin (`role = 'admin'`) accounts must be provisioned out-of-band via Supabase Auth + SQL Editor (or a future `service_role` Edge Function).
5. **Foreground Simulation:** `useSimulationTicker` runs only while the app is in the foreground.
