# ResQNow — Design System & UI/UX Strategy

## 1. Design Philosophy

ResQNow must feel **calm, authoritative, and ultra-fast**—combining the spatial clarity of **Uber/Ola** with the high-stakes precision of modern **emergency medical dispatch**.

- **Zero Friction Under Stress:** Patient home screen is 75% live map + 25% high-contrast bottom action sheet with one unmistakable primary CTA.
- **Daylight Legibility:** High-contrast typography and crisp surface elevation for outdoor readability.
- **Role-Distinct Visual Cues:**
  - **Patient Mode:** Clean light surface with Emergency Crimson (`#E11D48`) primary actions.
  - **Driver Mode:** Focused dark-slate console (`#0F172A`) to reduce glare while driving.
  - **Admin / Command Mode:** Crisp operational layout with distinct `SIMULATED` badges so demo data is never confused with real emergencies.

---

## 2. Color Tokens

| Token Name | Hex | Usage |
|---|---|---|
| `bg.primary` | `#F8FAFC` | Main light screen background (Patient / Admin) |
| `bg.surface` | `#FFFFFF` | Elevated bottom sheets, cards, modals |
| `bg.console` | `#0F172A` | Driver console & dark command header |
| `text.primary` | `#0F172A` | Headlines, ETA numbers, primary labels |
| `text.secondary` | `#475569` | Addresses, subtitles, vehicle metadata |
| `text.muted` | `#94A3B8` | Timestamps, secondary hints |
| `brand.emergency` | `#E11D48` | Primary SOS button, active emergency pin, urgent alerts |
| `brand.emergencyDark` | `#BE123C` | Pressed state for SOS button |
| `status.available` | `#10B981` | `available` ambulance marker, driver `online` toggle |
| `status.enRoute` | `#F59E0B` | `assigned` / `en_route` / `arrived` status pill & accent |
| `status.info` | `#2563EB` | `in_transit`, route polyline, patient GPS puck |
| `status.offline` | `#64748B` | `offline` / `cancelled` / `no_ambulance` neutral state |
| `status.simulated` | `#7C3AED` | `SIMULATED` badge & demo fleet indicator |
| `border.subtle` | `#E2E8F0` | Card hairlines and dividers |

---

## 3. Typography Scale

Using system sans-serif (`Inter` / Android `Roboto` fallback) with `fontVariant: ['tabular-nums']` for ETAs and distances:

- **Display / ETA:** `32px`, Bold (`700`), Line-height `38px`, `tabular-nums`
- **Screen Title:** `22px`, Bold (`700`), Line-height `28px`
- **Card Title / Vehicle:** `18px`, SemiBold (`600`), Line-height `24px`
- **Body / Address:** `15px`, Regular (`400`), Line-height `22px`
- **Caption / Badge:** `12px`, SemiBold (`600`), uppercase tracking `+0.5px`

---

## 4. Spacing, Radius & Elevation

- **Base Grid:** `4px` (`4, 8, 12, 16, 20, 24, 32`)
- **Screen Horizontal Padding:** `16px`
- **Minimum Touch Target:** `48dp x 48dp` on all buttons, chips, and toggles.
- **Radii:** Bottom Sheets `24px` top radius; Primary Buttons `16px`; Status Pills `9999px`.
- **Elevation:** `elevation: 6` on Android for floating map controls and bottom sheets.

---

## 5. Core Reusable Components

1. **`EmergencySOSButton`**
   - Full-width `56px` height, `#E11D48` fill, Reanimated pulse ring when idle, Heavy haptic feedback on press, loading spinner while `create_and_dispatch_request` runs.
2. **`SimulatedBadge`**
   - Compact `#7C3AED` / `#F3E8FF` pill reading `SIMULATED` shown on simulated ambulance cards, map markers, and Admin simulation banner.
3. **`ETACountdownCard`**
   - Displays route-aware ETA (`4 min`), distance (`1.4 km`), source tag (`Live Route` vs `Est.`), and a 4-step progress bar (`assigned` → `en_route` → `arrived` → `in_transit`).
4. **`AmbulanceMapMarker`**
   - Crisp vector marker with directional `heading`, color-coded ring (`available` = Green, `assigned`/`en_route`/`arrived` = Amber, `in_transit` = Blue, `offline` = Gray), and `SIM` dot if `is_simulated = true`.
5. **`EmergencyTypeChips`**
   - Horizontal pills: `general`, `cardiac`, `trauma`, `maternity`.
6. **`RoleHeaderBar`**
   - Floating top bar showing active role (`Patient`, `Driver`, `Admin`), Realtime connection indicator, and sign-out / demo-switch action.

---

## 6. Motion & Animation Guidelines (React Native Reanimated)

- **SOS Pulse:** 1.8s infinite scale/opacity pulse (`1.0 → 1.12`) on outer halo.
- **Bottom Sheet Transitions:** Spring (`damping: 20, stiffness: 180`) between Booking, No-Ambulance, and Live Tracking states.
- **Marker Movement:** Smooth coordinate interpolation over `2000ms` between GPS/simulation updates.
- **Performance Rule:** Animate only `transform` and `opacity` on the UI thread.
