# Contributing to ResQNow

1. **Never commit secrets:** `.env`, `SUPABASE_SERVICE_ROLE_KEY`, `ORS_API_KEY`, and keystores must never be committed.
2. **Preserve safety & security rules:**
   - Keep `strict: true` in `tsconfig.json`.
   - Never bypass RLS or expose `service_role` in client code.
   - Keep simulated fleet units marked `is_simulated = true`.
3. **Verification before PR/commit:**
   - Run `npx tsc --noEmit` (must exit `0`).
   - Run `git diff --check` (must exit `0`).
   - Do not modify already-deployed SQL migrations (`0001`–`0012`); add forward-only migrations instead.
