# ResQNow

**One Tap. Smarter Emergency Response.**

ResQNow is a student-built Android-first smart ambulance booking and emergency response prototype developed for **Keystone School of Engineering — Product-A-Thon**.

> **Simulation Notice:** ResQNow is a college demonstration prototype using simulated ambulance units (`is_simulated = true`) and verified static hospital records. It is **not** a real emergency medical service. In a real emergency, dial **108** or **112**.

---

## Core Features

- **Patient Module:** Email/password authentication, profile management, foreground GPS & manual/demo pickup selection, emergency category selection (`general`, `cardiac`, `trauma`, `maternity`), suitability-aware simulated SOS dispatch, live MapLibre tracking with route trimming, dynamic ETA/distance, pre-arrival cancellation, and simulated hospital transit (`arrived → in_transit → completed`).
- **Driver Module:** Dedicated Driver Login with `get_my_role() === 'driver'` verification, Online/Offline availability (`set_driver_availability`), Realtime incoming dispatch offers with 20-second countdown, atomic Accept/Reject (`accept_dispatch_offer`, `reject_or_expire_dispatch_offer`), and active trip status progression (`advance_trip_status`).
- **Admin Module:** Fleet Command dashboard with available/active/pending-offer metrics, simulated fleet seeding (`seed_simulated_fleet`), fleet unit overview, and recent request monitoring.
- **Security & Privacy:** Supabase PostgreSQL + PostGIS with `ENABLE` + `FORCE ROW LEVEL SECURITY`, `SECURITY DEFINER` RPCs with fixed `search_path`, anonymized nearby ambulance summaries (`get_nearby_ambulance_summary`), and server-side-only `SUPABASE_SERVICE_ROLE_KEY` / `ORS_API_KEY` in Edge Functions.

---

## Tech Stack

- **Mobile:** React Native, Expo SDK 58, TypeScript (`strict: true`), Expo Router, NativeWind v4, Reanimated, Zustand, TanStack Query
- **Maps & Routing:** `@maplibre/maplibre-react-native`, OpenFreeMap tiles, OpenRouteService → OSRM → Haversine fallback (`supabase/functions/get-route-eta`)
- **Backend:** Supabase PostgreSQL, PostGIS, Auth, Realtime, Edge Functions (`0001`–`0012` migrations)

---

## Documentation Index

### Project & Governance
- [COPYRIGHT.md](COPYRIGHT.md) — Original software copyright notice
- [LICENSE_DECISION.md](LICENSE_DECISION.md) — License options & pending owner decision
- [NOTICE.md](NOTICE.md) — Third-party notices and attributions
- [IP_AND_ASSET_REGISTER.md](IP_AND_ASSET_REGISTER.md) — Original & third-party asset register
- [CONTRIBUTING.md](CONTRIBUTING.md) — Safe contribution guidelines
- [SECURITY.md](SECURITY.md) — Responsible security disclosure

### Legal Readiness (`docs/legal/`)
- [Privacy Policy](docs/legal/PRIVACY_POLICY.md)
- [Terms of Use](docs/legal/TERMS_OF_USE.md)
- [Emergency & Simulation Disclaimer](docs/legal/EMERGENCY_AND_SIMULATION_DISCLAIMER.md)
- [Data Protection & Security](docs/legal/DATA_PROTECTION_AND_SECURITY.md)
- [Third-Party Attributions](docs/legal/THIRD_PARTY_ATTRIBUTIONS.md)
- [Legal Review Checklist](docs/legal/LEGAL_REVIEW_CHECKLIST.md)

### Technical Documentation (`docs/`)
- [Software Requirements Specification (SRS)](docs/SRS.md)
- [System Architecture](docs/SYSTEM_ARCHITECTURE.md)
- [Database Schema](docs/DATABASE_SCHEMA.md)
- [RLS & Auth Security](docs/RLS_AND_AUTH_SECURITY.md)
- [API & Edge Functions](docs/API_AND_EDGE_FUNCTIONS.md)
- [Installation & Setup](docs/INSTALLATION_AND_SETUP.md)
- [Environment Variables](docs/ENVIRONMENT_VARIABLES.md)
- [User Manual](docs/USER_MANUAL.md)
- [Testing & QA](docs/TESTING_AND_QA.md)
- [Known Limitations](docs/KNOWN_LIMITATIONS.md)
- [Deployment & Maintenance](docs/DEPLOYMENT_AND_MAINTENANCE.md)
- [Project Report](docs/PROJECT_REPORT.md)
