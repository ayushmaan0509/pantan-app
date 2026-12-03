# Pantan Rewards — mobile app (Phase 1)

The Android app (iOS-ready code) for Pantan Electricals' loyalty programme: electricians,
dealers and distributors in one app with role-based navigation. Phase 1 is the complete
front-end against a **mock API**: it works offline and has no backend or Firebase.

- Behaviour spec: `../../PANTAN_REWARDS_BUILD_SPEC_1.md` · Visual spec: `../../pantan-rewards-prototype_4.html`
- Decisions: `../../spec/` (start with `spec/README.md` and ADR-0008)
- Docs here: `docs/SCREEN_CHECKLIST.md`, `docs/API_CONTRACT.md`, `docs/DEMO_SCRIPT.md`, `docs/BUILD_CONVENTIONS.md`

## Install and run

Requires Node 20.19+ (tested on 24), JDK 17 and the Android SDK for native builds.

```bash
npm install
npx expo run:android          # builds a dev build and installs it on a connected device/emulator
npx expo start                # Metro only, for an already-installed dev build
```

The app uses native modules that aren't in Expo Go (camera barcode scanning, view-shot, media
library), so use a development build (`expo run:android`), not Expo Go.

**On a physical phone over Wi-Fi:** enable Developer options → Wireless debugging, then
`adb pair <ip>:<pairing-port> <code>` and `adb connect <ip>:<port>`, then `npx expo run:android`.
If the app can't reach Metro: `adb reverse tcp:8081 tcp:8081`.

## Build the APK

**Local (no Expo account):**

```bash
npx expo prebuild -p android --clean
cd android && ./gradlew assembleRelease        # gradlew.bat on Windows
# → android/app/build/outputs/apk/release/app-release.apk (signed with the debug keystore)
```

**Cloud (EAS):**

```bash
npm i -g eas-cli && eas login
eas build -p android --profile preview         # APK, mock API, demo mode on
```

`eas.json` profiles: `preview` = APK with `EXPO_PUBLIC_API_MODE=mock`, `EXPO_PUBLIC_DEMO_MODE=true`;
`production` = app bundle with `firebase` mode (Phase 2) and demo mode off.

## Environment flags

| Flag | Values | Effect |
|---|---|---|
| `EXPO_PUBLIC_API_MODE` | `mock` (default) / `firebase` | Which `PantanApi` implementation `src/api/index.ts` returns. `firebase` is Phase 2. |
| `EXPO_PUBLIC_DEMO_MODE` | `true` (default) / `false` | Enables the Demo Panel, login pre-fill and tap-to-scan simulation. |

Defaults live in `.env`. Business constants and every client placeholder (support phone,
auto-complete hours, legal text, package name…) are in `src/config/app.ts`.

## Demo Panel

Long-press the PANTAN logo in the red app bar for 1.5 s, or tap "Pantan Rewards · Version 1.0"
five times on a Profile. It switches persona, plays the other party (confirm / cancel / report),
plays the admin (resolve disputes, approve distributors, pay or reject claims), moves the clock
(+1 h, +24 h), forces scan outcomes, slows or fails the network, shows scannable demo QR codes,
and resets or exports the mock database. Pitch walkthrough: `docs/DEMO_SCRIPT.md`.

## Demo accounts and QR payloads

Password for all: `demo1234` (demo mode accepts any non-empty password for these).

| Username | Role | Notes |
|---|---|---|
| `nabil` | Electrician | Nabil, PAN-10245, 420 points |
| `abc.electricals` | Dealer | ABC Electricals, DL-2231, 2,000 points, linked to PQR |
| `pqr.distributors` | Distributor | PQR Distributors, DS-0417, 8,500 points |
| `sen.lighting` | Dealer | DL-2187, **paused** (not taking redemptions) |
| `kumar.electric` | Dealer | DL-2154 |
| `new.distributor` | Distributor | Pending approval (AP-30944) |

| QR | Payload |
|---|---|
| Product (unused, 100 pts) | `PANTAN:P:PAN-MS16-0421` |
| Product (already used) | `PANTAN:P:PAN-MC32-0187` |
| Product (not eligible) | `PANTAN:P:PAN-XX99-0001` |
| Dealer ABC Electricals | `PANTAN:D:DL-2231` |
| Dealer Sen Lighting (paused) | `PANTAN:D:DL-2187` |
| Distributor PQR | `PANTAN:S:DS-0417` |
| Distributor not linked to ABC | `PANTAN:S:DS-0999` |

Manual entry accepts the bare code (`PAN-MS16-0421`, `DL-2231`, `DS-0417`); dashes are optional.

## Project layout

```
src/
  api/          types.ts (the PantanApi contract) · index.ts (picks the implementation) · mock/ · firebase/README.md
  app/          navigation (RootNavigator, RoleTabs, routes, nav helpers), fonts
  components/   icons · illustrations · layout (AppBar, TopBar, TabBar, SideMenu) · ui (design-system kit) · domain
  config/       app.ts — business constants and client placeholders
  hooks/        TanStack Query hooks — the only thing screens call
  i18n/         English, বাংলা, हिन्दी
  screens/      auth · signup · home · redeem · receiver · content · profile · demo
  store/        Zustand: session, prefs, ui
  theme/        tokens from the HTML prototype
  utils/        Indian number/date formatting, QR payloads, IDs
scripts/        extract-design.mjs, glyph-catalog.mjs, build-icons.mjs, make-brand-assets.mjs, gen-api-contract.mjs
docs/design-extract/   text, markup, SVGs and screenshots extracted from the prototype
```

Route names equal the HTML template ids, so QA maps screens 1:1.

## Checks

```bash
npm run typecheck
npm run lint
npm test                # business rules, mock API flows, component tests
```

## How Phase 2 swaps in Firebase

Screens never touch the backend: they call hooks in `src/hooks`, which call `api`, which
implements the `PantanApi` interface in `src/api/types.ts` (documented in
`docs/API_CONTRACT.md`). Phase 2 adds `src/api/firebase/FirebaseApi.ts` implementing the same
interface (Firebase Auth email/password, Firestore reads, and every point movement as a Cloud
Function in a transaction; see `src/api/firebase/README.md`), then sets
`EXPO_PUBLIC_API_MODE=firebase`. No screen code changes. The Demo Panel (`src/api/demo.ts`) is
mock-only and disappears with `EXPO_PUBLIC_DEMO_MODE=false`.
