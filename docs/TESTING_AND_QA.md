# Testing & QA

## Automated Checks
- TypeScript: `npx tsc --noEmit` (must exit `0`).
- Diff hygiene: `git diff --check` (must exit `0`).

## Manual Device Scenarios (Vivo T1)
1. **Auth & Role Routing:** Patient signup/login, Driver Login role check, Admin dashboard access.
2. **Pickup & Discovery:** GPS fix, Keystone Campus preset, manual coordinates, nearby simulated pins.
3. **2-Device Offer Flow:** Patient SOS → Driver receives Realtime offer → Accept/Reject/Expiry → Patient tracking.
4. **Live Tracking & Hospital Transit:** `assigned → en_route → arrived → in_transit → completed`, route trimming, `Completed • 0 km`, and `Back to Patient Home`.
