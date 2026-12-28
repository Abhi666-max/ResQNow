<div align="center">
  <img src="assets/images/resqnow-logo.jpg" alt="ResQNow Logo" width="96" height="96" />
  <h1>ResQNow</h1>
  <p><strong>Smart Ambulance Booking &amp; Emergency Response Platform</strong></p>
  <p><a href="https://resqnow-v1.vercel.app/">https://resqnow-v1.vercel.app/</a></p>
  <p>
    <img src="https://img.shields.io/badge/Expo-58.1.2-000020?logo=expo&logoColor=white" alt="Expo" />
    <img src="https://img.shields.io/badge/React%20Native-0.88.2-61DAFB?logo=react&logoColor=black" alt="React Native" />
    <img src="https://img.shields.io/badge/TypeScript-6.0.3-3178C6?logo=typescript&logoColor=white" alt="TypeScript" />
    <img src="https://img.shields.io/badge/Supabase-PostgreSQL%20%2B%20PostGIS-3ECF8E?logo=supabase&logoColor=white" alt="Supabase" />
    <img src="https://img.shields.io/badge/MapLibre-11.5.2-396CB2" alt="MapLibre" />
  </p>
</div>

ResQNow is a smart ambulance booking and emergency response platform designed to connect people requesting emergency transport with available ambulance services through real-time dispatch, live tracking and hospital coordination.

> **Demo & Simulation Notice:** ResQNow's current fleet workflow is built for controlled simulated dispatch (`is_simulated = true`) and academic/product demonstration. It is not certified for real-world emergency dispatch or integrated with public 108/911 emergency services.

---

## Download Android APK

Download the standalone Android release APK from GitHub Releases:

- **Latest Release:** [ResQNow v1.0.0 — Android Release](https://github.com/Abhi666-max/ResQNow/releases/tag/v1.0.0)
- **Direct APK Download:** [`ResQNow-v1.0.0-arm64.apk`](https://github.com/Abhi666-max/ResQNow/releases/download/v1.0.0/ResQNow-v1.0.0-arm64.apk) (48.82 MB)
- **Compatibility:** **ARM64 (`arm64-v8a`) Android devices only** (`com.resqnow.app`)

---

## Table of Contents

- [Download Android APK](#download-android-apk)

- [Problem & Solution](#problem--solution)
- [Key Capabilities](#key-capabilities)
- [Architecture](#architecture)
- [Technology Stack](#technology-stack)
- [Project Structure](#project-structure)
- [Setup & Installation](#setup--installation)
- [Environment Variables](#environment-variables)
- [Running Locally & Building](#running-locally--building)
- [How to Use](#how-to-use)
- [Testing & Validation](#testing--validation)
- [Security & Privacy](#security--privacy)
- [Known Limitations](#known-limitations)
- [Credits & License](#credits--license)

---

## Problem & Solution

**Problem:** During medical emergencies, coordinating an available ambulance, sharing accurate pickup coordinates, tracking arrival, and selecting a suitable verified hospital often relies on fragmented phone calls with no live visibility.

**Solution:** ResQNow unifies **Patient**, **Driver**, and **Admin** portals in a single Expo React Native application backed by Supabase PostgreSQL + PostGIS, atomic parallel dispatch RPCs, Supabase Realtime, MapLibre vector maps, and Edge Functions for routing and multilingual translation.

---

## Key Capabilities

### Patient Portal
- **Authentication & Recovery:** Email/password sign-up with branded confirmation email (`supabase/templates/confirmation.html`), `/auth/callback` PKCE/OTP verification, and Forgot/Reset Password flow.
- **Medical Profile:** Edit basic info, `+91` 10-digit Indian mobile number, blood group, allergies, medical conditions, medications, and emergency contact.
- **SOS & Pickup Selection:** Interactive MapLibre map (Android) with GPS detection, manual pin placement, 6 emergency types (`general`, `cardiac`, `trauma`, `maternity`, `stroke`, `breathing`), and Nearby Hospitals preview.
- **Live Tracking & Contact:** Real-time ambulance marker, route polyline, ETA/distance countdown, trip cancellation, **Message Driver** (with voice notes & quick messages), and **Call Driver** (`tel:` link when driver phone is available).

### Driver Portal
- **Driver Console:** Online/Offline availability toggle, assigned ambulance details (`RN-AMB-01` / `RN-AMB-02`), and simulated-safe GPS heartbeat (skips idle simulated units so base chowks remain fixed until a trip is active).
- **Parallel Offer Handling:** Real-time `dispatch_offers` subscription with 30-second countdown, atomic first-accept-wins acceptance, and rejection/expiry fallback.
- **In-App Navigation & Lifecycle:** Full-screen MapLibre driver-centered navigation with automatic destination switch from Patient Pickup to Hospital on `in_transit`, plus `assigned → en_route → arrived → in_transit → completed` controls.
- **Multilingual Chat & Voice Notes:** Real-time text chat, Expo Audio voice recording/playback, quick-message chips, and Groq-powered translation (English, Hindi, Marathi).

### Admin Portal
- **Operations Dashboard:** Light SaaS interface (Web & Mobile) with KPIs, Fleet, Drivers, Requests, Live Map, Analytics, Audit Logs, and Hospitals tabs.
- **Fleet & Hospital CRUD:** Create and Edit Ambulance/Hospital modals (`admin_create_*`, `admin_update_*`), ambulance active toggle (`admin_set_ambulance_active`), driver availability toggle (`admin_set_driver_availability`), driver provisioning, and dispatch retry (`admin_retry_dispatch`).

---

## Architecture

![ResQNow System Architecture](docs/assets/architecture.svg)

### Patient → Dispatch → Driver → Hospital Workflow

```mermaid
sequenceDiagram
  participant P as Patient App
  participant DB as Supabase (PostGIS + RPCs)
  participant D1 as Driver 1
  participant D2 as Driver 2

  P->>DB: create_and_dispatch_request(lat, lng, type)
  DB->>D1: Realtime dispatch_offer (30s TTL)
  DB->>D2: Realtime dispatch_offer (30s TTL)
  D1->>DB: accept_dispatch_offer(offer_id)
  DB-->>D2: Cancel sibling pending offer
  DB-->>P: Realtime status = assigned
  D1->>DB: advance_trip_status (en_route -> arrived -> in_transit -> completed)
  DB-->>P: Live GPS, Hospital Destination & Completion
```

---

## Technology Stack

| Layer | Technology |
| :--- | :--- |
| **Mobile & Web App** | Expo `~58.1.2`, React Native `0.88.2`, React `19.3.0`, Expo Router `~58.0.35` |
| **Language & Styling** | TypeScript `~6.0.3` (`strict: true`), NativeWind `^4.2.7`, Tailwind CSS `^3.4.19` |
| **State & Data** | Zustand `^5.1.0`, TanStack React Query `^5.108.7` |
| **Maps & Location** | `@maplibre/maplibre-react-native` `^11.5.2`, `expo-location`, OpenFreeMap tiles |
| **Audio & Storage** | `expo-audio` `~58.0.12`, `expo-secure-store`, Supabase Private Storage |
| **Backend** | Supabase PostgreSQL + PostGIS, Row-Level Security, Realtime, Edge Functions (Deno) |
| **Routing & AI** | `get-route-eta` (ORS → OSRM → Haversine), `translate-message` (Groq `llama-3.1-8b-instant`) |

---

## Project Structure

```text
ResQNow/
├── android/                  # Native Android Gradle project (com.resqnow.app)
├── assets/                   # App icons, splash, ambulance-top.png, resqnow-logo.jpg
├── docs/assets/              # Architecture SVG diagram
├── public/                   # Static web assets (resqnow-logo.jpg)
├── src/
│   ├── app/
│   │   ├── (auth)/           # welcome, login, driver-login, register, forgot-password
│   │   ├── (patient)/        # index (Home Map), tracking, profile, edit-profile
│   │   ├── (driver)/         # index (Console + In-App Nav), chat, profile, settings
│   │   ├── (admin)/          # index (Dashboard), profile
│   │   ├── auth/             # callback.tsx, reset-password.tsx
│   │   └── _layout.tsx       # Root providers & AuthNavigationGate
│   ├── components/           # TripChatModal, HospitalVerificationModal, AdminHeader, etc.
│   ├── hooks/                # useLocation, useRealtimeTrip, useSimulationTicker
│   ├── services/             # auth, dispatch, driver, admin, chat, routing, translation
│   ├── stores/               # authStore, driverPrefsStore
│   ├── types/                # database.types.ts, domain.ts
│   └── utils/                # geo.ts (+ __tests__/geo.test.ts), maplibre.ts/.web.ts
├── supabase/
│   ├── functions/            # get-route-eta, translate-message, admin-provision-driver
│   ├── migrations/           # 0001 through 0030 SQL migrations
│   └── templates/            # confirmation.html
├── app.json                  # Expo config (scheme: resqnow, package: com.resqnow.app)
├── package.json              # Scripts & dependencies
└── vercel.json               # Web SPA rewrite config (dist/)
```

---

## Setup & Installation

### Prerequisites
- Node.js 20+ and npm
- Android Studio / Android SDK + JDK 17 (for Android builds)
- A Supabase project with PostGIS enabled

### Install Dependencies
```bash
npm install
```

### Supabase Setup
1. Apply SQL migrations `supabase/migrations/0001_*.sql` through `0030_*.sql` in order via the Supabase SQL Editor.
2. Deploy Edge Functions (`get-route-eta`, `translate-message`, `admin-provision-driver`) and set server-side secrets (`GROQ_API_KEY`, `ORS_API_KEY`, `SUPABASE_SERVICE_ROLE_KEY`).
3. In Supabase Dashboard → **Authentication → URL Configuration**, add `resqnow://auth/callback` and your web `/auth/callback` URL to **Redirect URLs**.
4. Optionally paste `supabase/templates/confirmation.html` into **Authentication → Email Templates → Confirm signup**.

---

## Environment Variables

Copy `.env.example` to `.env` and fill in your Supabase project values:

```env
EXPO_PUBLIC_SUPABASE_URL=https://your-project-ref.supabase.co
EXPO_PUBLIC_SUPABASE_ANON_KEY=your-supabase-anon-key
```

> **Security:** Never place `SUPABASE_SERVICE_ROLE_KEY`, `GROQ_API_KEY`, or `ORS_API_KEY` in `.env` or any `EXPO_PUBLIC_` variable.

---

## Running Locally & Building

```bash
# Start Metro dev server
npm start

# Run Android development build
npm run android

# Export production web bundle (outputs to dist/)
npx expo export --platform web

# Build standalone ARM64 Android release APK
cd android
.\gradlew.bat assembleRelease -PreactNativeArchitectures=arm64-v8a
```

---

## How to Use

- **Patient:** Sign up or log in → set pickup via GPS or map tap → choose an emergency type → tap **REQUEST AMBULANCE NOW** → track live arrival, message/call the driver, and view trip completion.
- **Driver:** Log in with an authorized driver account → toggle **Online** → accept an incoming 30-second offer → tap **Navigate to Pickup** for in-app MapLibre navigation → advance status (`en_route` → `arrived` → `in_transit` → `completed`) → toggle **Offline** when done.
- **Admin:** Log in with an authorized admin account → manage Fleet, Drivers (including Online/Offline availability), Hospitals (verification & active status), Emergency Requests, Live Map, and Audit Logs.

---

## Testing & Validation

```bash
# Run unit tests (geo & ETA math)
npm test

# Run TypeScript type check
npx tsc --noEmit

# Check Git whitespace/diff hygiene
git diff --check
```

---

## Security & Privacy

- All privileged database operations use `SECURITY DEFINER` RPCs with `SET search_path = public, extensions, pg_temp`, `REVOKE ALL ... FROM PUBLIC, anon`, and `auth.uid()` / `get_my_role()` checks.
- Patient Home uses `get_nearby_ambulance_summary` (rounded coordinates, no driver PII). Exact coordinates are visible only to the assigned Patient, owning Driver, and Admins.
- `GROQ_API_KEY` and `ORS_API_KEY` are stored exclusively in Supabase Edge Function secrets.

---

## Known Limitations

- MapLibre interactive maps render on Android/iOS native builds; web builds display a fallback notice via `src/utils/maplibre.web.ts`.
- `pg_cron` scheduling for `sweep_expired_dispatch_offers()` (`0027`) must be enabled manually if automated server-side sweeping is desired.
- Live end-to-end verification of the latest Driver Navigation, Voice Notes, and `0029`/`0030` SQL migrations on a physical device remains to be completed.

---

## Credits & License

- **Project Creator:** Abhijeet Kangane ([GitHub](https://github.com/Abhi666-max/ResQNow))
- **Core Technologies:** [Expo](https://docs.expo.dev/), [React Native](https://reactnative.dev/), [Supabase](https://supabase.com/docs), [MapLibre](https://maplibre.org/), [NativeWind](https://www.nativewind.dev/), [TanStack Query](https://tanstack.com/query/latest), [Zustand](https://zustand-demo.pmnd.rs/)
- **Routing, Maps & AI Services:** [OpenFreeMap](https://openfreemap.org/), [OpenRouteService](https://openrouteservice.org/), [OSRM](https://project-osrm.org/), [Groq](https://console.groq.com/docs)
- **License:** Proprietary — Copyright (c) 2026 Abhijeet Kangane. All rights reserved. See [LICENSE](LICENSE) for full terms.
