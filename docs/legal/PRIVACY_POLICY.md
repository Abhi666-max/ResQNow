# Privacy Policy (Draft — Student Prototype)

> **Disclaimer:** This document is a draft for a student demonstration prototype and is **not** final legal advice. Fill in `[OWNER_OR_TEAM_NAME_PLACEHOLDER]` and `[CONTACT_EMAIL_PLACEHOLDER]` before public distribution.

**Effective Date:** [DATE_PLACEHOLDER]  
**Operator:** [OWNER_OR_TEAM_NAME_PLACEHOLDER]

## 1. Information We Collect
- **Account & Profile Data (Supabase Auth & `public.profiles`):** Email address, full name, phone number, and assigned role (`patient`, `driver`, or `admin`).
- **Location Data:** Foreground GPS coordinates (when permitted by the user) or manually selected/demo pickup coordinates (`pickup_lat`, `pickup_lng`, `pickup_address`) used solely to display the map, fetch anonymized nearby simulated ambulances, and compute simulated routes/ETAs. Background location tracking is not used.
- **Emergency Request & Trip Data (`public.emergency_requests`, `dispatch_offers`, `request_status_logs`):** Selected emergency category (`general`, `cardiac`, `trauma`, `maternity`), trip status timestamps, and simulated ambulance/hospital assignment records.

## 2. How We Use Information
- To authenticate users and enforce role-based access (`patient`, `driver`, `admin`).
- To demonstrate simulated ambulance dispatch, driver offer acceptance, live map tracking, and hospital transit.

## 3. Third-Party Services
- **Supabase:** Hosts authentication, PostgreSQL/PostGIS database, Realtime, and Edge Functions.
- **OpenFreeMap / OpenStreetMap:** Serves map tiles.
- **OpenRouteService (optional) / OSRM:** Computes road routes and ETAs from pickup/ambulance coordinates.

## 4. Data Retention & Deletion
- Account and trip records are stored in the project's Supabase PostgreSQL database. Self-service account deletion is **not** currently implemented in the mobile UI; deletion requests must be directed to `[CONTACT_EMAIL_PLACEHOLDER]` for manual administrator handling.

## 5. Contact
For privacy questions or data requests, contact: **[CONTACT_EMAIL_PLACEHOLDER]**.
