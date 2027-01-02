Continue Phase 3 of ResQNow. `src/components/TripMap.tsx` has been created, but it has NOT yet replaced the inline MapLibre maps in either screen.

**Complete the actual integration now.**

### Required changes
1. Integrate the shared `<TripMap />` component into:
   - `src/app/(patient)/tracking.tsx`
   - `src/app/(driver)/index.tsx`

2. Remove duplicated inline MapLibre map markup only after confirming the shared component supports all required props and behavior.

3. Both screens must render the same:
   - MapLibre style
   - Ambulance marker and its current coordinates
   - Pickup and selected hospital markers
   - Road route geometry
   - Camera centering and destination selection
   - Route distance and ETA behavior

4. Patient and Driver must use the same active trip/ambulance coordinates from Supabase. Driver map must never hide the ambulance marker during an active trip.

5. Ensure destination changes correctly:
   - `assigned` / `en_route` → pickup
   - `arrived` / `in_transit` → selected hospital

6. Verify realtime updates and simulation ticker refresh both screens. Prevent stale coordinates, duplicate subscriptions, and excessive route API calls. Clean up subscriptions on unmount.

7. Preserve existing role-specific controls:
   - Patient: read-only lifecycle; no driver action buttons.
   - Driver: Mark Arrived, Start Trip to Hospital, Mark Completed.
   - Do not change simulation speeds, database schema, SQL migrations, or lifecycle behavior.

### Validation
- Run `npm test`
- Run `npx tsc --noEmit`
- Run `git diff --check`
- Inspect both screens and confirm `<TripMap />` is actually rendered by each.

Do NOT build APK.
Do NOT commit, push, release, or deploy.
Do NOT run SQL migrations.

Report the exact files changed and confirm whether both screens now use the same shared map component. Be honest about any remaining limitations.