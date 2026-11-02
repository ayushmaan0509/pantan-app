# Pantan Rewards: Mobile App Build Spec for Claude Code

## Phase 1: Complete front-end (React Native) with a mock API

> **How to use this file:** put it in the repo root next to the HTML prototype and tell Claude Code:
> *"Read `PANTAN_REWARDS_BUILD_SPEC.md` fully, then build Phase 1 exactly as specified. Use `design/pantan-rewards-prototype.html` as the visual source of truth."*

---

## 0. Your role and the goal

You are a senior React Native engineer. Build the production-quality front-end of the **Pantan Rewards** Android app (iOS-ready code, Android first). The app will be used to pitch to the client, so it must look and behave like the finished product, not like a wireframe.

**Phase 1 (this task):**

- Every screen, flow and interaction for all three app personas: Electrician, Dealer and Distributor.
- A mock API layer with realistic data, latency, state changes and error cases, so the app feels completely real offline.
- **No Firebase, no backend and no network calls** in this phase (the only exception is Google Fonts at build time).
- At the end you produce an **installable APK**.

**Phase 2 (NOT now, but design for it):** Firebase becomes the backend: Auth, Firestore, Cloud Functions, Storage and Cloud Messaging. A separate **web admin portal** (Section 14) manages approvals, claims, disputes, products, offers and content. Your Phase 1 code must let Phase 2 swap the mock API for a Firebase implementation **without touching any screen code**.

**Definition of done:**

- All screens in Section 9 are implemented and reachable.
- They visually match the HTML prototype (colours, spacing, typography, copy, icons, illustrations).
- Every flow in Section 15 works end-to-end on a real Android device.
- An APK is produced.

---

## 1. Source of truth: the HTML prototype

The repo contains **`design/pantan-rewards-prototype.html`**. Ask the user for the path if it's elsewhere. It's a single self-contained file holding a clickable prototype of **90 screens**. **When this spec and the HTML disagree on visuals or copy, the HTML wins.** When they disagree on behaviour or business rules, **this spec wins**: some HTML values are static snapshots, and Section 13 lists the known ones.

### 1.1 How the HTML is structured (read it, don't guess)

- Each screen is a `<template id="tpl-SCREEN_NAME">…</template>`. Its inner HTML is the exact layout, with inline styles (px, colours, radii, font sizes and weights), inline SVG icons and illustrations, and all copy.
- Each screen's behaviour is in a script block: `SCREENS["SCREEN_NAME"] = { props: {...}, C: (function(){ class Component extends DCLogic { renderVals() {...} } ... })() }`. These hold the dynamic bits: carousels, filters, toggles, search and mock lists.
- Templates use holes like `{{name}}`, `<sc-if value="{{flag}}">` (conditional) and `<sc-for list="{{items}}" as="x">` (loop).
- Navigation is `href="OTHER_SCREEN.dc.html"`. At runtime these become `data-go` attributes, and the left sidebar lists every screen in order.
- Open the file in a browser. `…/pantan-rewards-prototype.html#DealerHome` opens a specific screen, and the phone frame is 390 × 844 CSS px.

### 1.2 Extract before you build

Write a small script, `scripts/extract-design.mjs` (Node), that:

1. Dumps every template's visible text to `docs/design-extract/<Screen>.txt`, so you can copy strings **verbatim**.
2. Dumps every distinct inline `<svg>` to `docs/design-extract/svg/<Screen>-<n>.svg`. You'll reuse these as `react-native-svg` components through `SvgXml`; this works for the illustrations, the logo, product icons and UI icons.
3. Optionally takes a 390 × 844 screenshot of every screen with Playwright, into `docs/design-extract/png/<Screen>.png`, for side-by-side visual QA.

### 1.3 Fidelity rules

- The design width is **390**. Map HTML `px` to React Native `dp` **1 : 1**. Don't scale fonts with screen width.
- Use the HTML's paddings, gaps, radii, border widths, shadows (approximate shadows with `elevation` plus iOS shadow props), font sizes and weights, and colours **exactly**.
- Copy text **exactly**, including the Hinglish strings ("Scheme Dekho", "Aapke liye offers", "Sab dekho", "Naye products", "Catalogue dekho", "PANTAN DHAMAKA").
- Icons and illustrations must be the **same SVGs** as in the HTML. Don't substitute a different icon style.
- Keep all 44 dp minimum touch targets.

---

## 2. Product overview

**Pantan Rewards** is a loyalty and cash-redemption app for Pantan Electrical Accessories, based in Kolkata, India. Points: **1 point = ₹1**.

| Persona | Platform | What they do |
|---|---|---|
| **Electrician** | App | Scans the QR on a Pantan product box, and points are **credited instantly** (no approval). Redeems points for cash at **any** dealer by scanning that dealer's QR. **Not linked to any dealer.** Minimum redemption is **100 points**. |
| **Dealer** | App | Shows **My QR** at the counter. Electricians scan it to redeem, the dealer hands over cash, and the points move to the dealer. The dealer then redeems their points for cash with **their one linked distributor** by scanning the distributor's QR. **No minimum.** Signs up with the Distributor ID and needs **no approval**. |
| **Distributor** | App | Shows **My QR**. Dealers scan it, the distributor gives cash, and the points move to the distributor. Claims points back from **Pantan** (bank payout) through the admin. **No minimum.** Signup **needs admin approval**, after which the admin issues a **Distributor ID** (e.g. `DS-0417`), which the distributor shares with their dealers. |
| **Admin** | Web portal (Phase 2) | Approves distributors and issues their IDs, reviews and pays claims, resolves disputes, and manages products, QR batches, PDFs, offers, banners, content and settings. |

### 2.1 The money loop

1. Electrician scans a product QR: +points.
2. The electrician scans a **dealer's** QR, chooses an amount and taps **Request ₹X Cash**. The points are **put on hold**; they haven't moved yet.
3. The dealer gives the cash and the electrician taps **I Got the Cash**. The points move to the dealer.
4. The dealer scans **their distributor's** QR and the same hold-and-confirm flow runs. The points move to the distributor.
5. The distributor submits a **Claim from Pantan**. The admin reviews it, pays to the bank, and the points are deducted.

**Nobody approves anything at the counter**, so there's no argument at the counter. The person *receiving* points only sees the request. The person *redeeming* confirms receipt or cancels. Full rules are in Section 10.

---

## 3. Scope

### 3.1 In scope (Phase 1)

- All screens listed in Section 9, for all three personas.
- Auth UI: login, sign-up with OTP UI, and forgot password, all against the mock API.
- A real camera QR scanner (`expo-camera`) plus manual code entry. A demo fallback lets you tap the viewfinder to simulate a scan.
- Real rendered QR codes on My QR screens (`react-native-qrcode-svg`), so you can scan them from a second phone.
- In-app PDF viewer screens with text search, plus Download and Share of bundled sample PDFs.
- Language switching between English, বাংলা and हिन्दी (i18n infrastructure plus translations).
- Local persistence (AsyncStorage) of the mock database and the session, so data survives app restarts.
- **Presenter / Demo Panel** to simulate the "other party" and admin actions on a single phone (Section 12).
- An APK build (Section 16).

### 3.2 Out of scope (Phase 1), but keep the seams ready

- Firebase SDKs, any real backend, push notifications (show in-app notifications only), real SMS OTP, real email, payments.
- The web admin portal. It's specified in Section 14 for Phase 2; don't build it now.

---

## 4. Tech stack (use exactly this)

| Concern | Choice |
|---|---|
| Framework | **Expo SDK (latest stable)**, React Native, **TypeScript strict** |
| Navigation | **React Navigation v7**: native-stack, bottom-tabs, custom drawer overlay |
| State | **Zustand** (session, UI prefs) plus **TanStack Query** for all API reads and mutations (cache, loading and error states, invalidation) |
| Mock persistence | `@react-native-async-storage/async-storage` |
| SVG | `react-native-svg` (`SvgXml` for illustrations extracted from the HTML) |
| QR render | `react-native-qrcode-svg` |
| Camera / QR scan | `expo-camera` (`CameraView` with `barcodeScannerSettings: { barcodeTypes: ['qr'] }`, torch support) |
| Fonts | `expo-font` plus `@expo-google-fonts/plus-jakarta-sans` (400, 500, 600, 700, 800) and `@expo-google-fonts/kalam` (400, for the handwritten "Scan Earn Redeem" only) |
| Gradients | `expo-linear-gradient` (banners, quick-access tiles, progress bar). Use `react-native-svg` `RadialGradient` where the HTML uses radial gradients |
| Clipboard / Share | `expo-clipboard`, React Native `Share`, `expo-sharing` |
| Files | `expo-file-system`, `expo-asset` (bundled sample PDFs), `expo-document-picker` and `expo-image-picker` (invoice, photo attachments) |
| Save QR image | `react-native-view-shot` plus `expo-media-library` |
| i18n | `i18next` plus `react-i18next` (en, bn, hi) |
| Haptics | `expo-haptics` (successful scan, confirmations) |
| Toasts | A small custom `Toast` component matching the design (don't use a third-party UI kit) |
| Safe area / status bar | `react-native-safe-area-context`, `expo-status-bar` |
| Testing | Jest plus `@testing-library/react-native` (business logic and key components) |
| Lint / format | ESLint (expo config) plus Prettier |

**Do NOT add:** any Firebase package, UI kits (NativeBase, Paper, Tamagui and so on) or icon fonts. All UI is hand-built to match the HTML.

**Font token:** all text uses `theme.font.family`. It defaults to **Plus Jakarta Sans** because that's what the HTML uses. The client may switch to **Manrope**, **DM Sans** or **Inter** (variants of the prototype exist), so the family must be changeable in **one place**, `src/theme/typography.ts`.

---

## 5. Project structure

```
pantan-rewards/
  app.json / app.config.ts          # name "Pantan Rewards", android.package "com.pantan.rewards" (confirm with client), version 1.0.0
  eas.json                          # preview profile builds an APK (Section 16)
  design/pantan-rewards-prototype.html
  docs/
    design-extract/                 # output of scripts/extract-design.mjs
    SCREEN_CHECKLIST.md             # every screen with built / verified status (keep it updated)
    API_CONTRACT.md                 # generated from src/api/types.ts: methods, params, responses, errors
    DEMO_SCRIPT.md                  # click-by-click pitch script for all 3 personas
  scripts/extract-design.mjs
  assets/
    fonts/ (if not using expo-google-fonts)
    pdfs/sample-catalogue.pdf, sample-switches.pdf, …   # small placeholder PDFs for Download and Share
    images/ app icon, adaptive icon, splash (red #C8102E with the white Pantan lockup)
  src/
    app/                            # navigation: RootNavigator, AuthStack, ElectricianTabs, DealerTabs, DistributorTabs, shared stacks
    screens/
      auth/ signup/ electrician/ dealer/ distributor/ shared/ content/ pdf/ profile/
    components/
      layout/  AppBar, TopBar, DarkTopBar, TabBar, CenterTabButton, SideMenu, ActionBar, Screen
      ui/      Button, Card, Row, Chip, StatusChip, Field, PasswordField, SelectField, OtpInput,
               SegmentedControl, AmountPicker, RadioCard, Toggle, Accordion, Timeline, Hero,
               BigAmountCard, InfoBox, VerifiedBanner, PartyCard, PersonRow, HistoryRow,
               EmptyState, Toast, Skeleton, ProgressBar, FilterChips, SearchBar
      domain/  SchemeBannerCarousel, PointsCard, ScanProductCard, QuickAccess, TodoCard, QrCta,
               IdCard (side menu), DistributorIdCard, QrCodeCard, PdfViewer, CategoryPdfTile,
               CatalogueHeroCard, OfferCard, UpdatesList, CountdownBoxes, GoldCoin
      icons/   one component per icon extracted from the HTML (24×24 stroke icons)
      illustrations/ ElectricianHero, ShopIllustration, TruckIllustration, WelcomeScene1..3,
               ProductIcon(kind), PantanSymbol, PantanLockup, QrMock
    theme/   colors.ts, typography.ts, spacing.ts, radii.ts, shadows.ts, index.ts
    i18n/    index.ts, en.json, bn.json, hi.json
    api/
      types.ts          # domain types plus the PantanApi interface (the contract)
      index.ts          # chooses the implementation from EXPO_PUBLIC_API_MODE ('mock' | 'firebase')
      mock/
        MockApi.ts      # implements PantanApi
        db.ts           # in-memory DB, AsyncStorage persistence, seed and reset
        seed/           # JSON fixtures (Section 11.4)
        rules.ts        # business rules (pure functions, unit-tested)
        clock.ts        # demo clock (supports "time travel")
        latency.ts      # 300–800 ms random delay; error-injection switch
      firebase/
        README.md       # Phase 2 notes only. NO firebase code or dependencies in Phase 1
    hooks/      useSession, useWallet, useRedemption, …  (TanStack Query wrappers)
    store/      session.ts, prefs.ts, demo.ts (Zustand)
    utils/      format.ts (₹ and Indian digit grouping, dates), qr.ts (payload parse/build), ids.ts
    config/     app.ts (business constants and placeholder strings, Section 13)
```

---

## 6. Design system (exact tokens from the HTML)

### 6.1 Colours (`src/theme/colors.ts`)

| Token | Hex | Use |
|---|---|---|
| `red` | `#C8102E` | Brand. App bar, top bars, primary buttons, active tab, links |
| `redTint` | `#FDECEE` | Active tab pill, avatar backgrounds, "Offer" tag |
| `redDark` | `#A00D25` | Danger text (Logout) |
| `ink` | `#1C1B1A` | Primary text, dark cards ("Show My QR") |
| `ink2` | `#5E5A55` | Secondary text |
| `placeholder` | `#8A847D` | Input placeholder (weight 500) |
| `line` | `#E8E4DF` | Card borders, dividers |
| `fieldBorder` | `#D6D0C9` | Input borders (1.5), secondary button border |
| `pointsBorder` | `#CFC6BB` | Points card border (1.5) |
| `bg` | `#F6F4F1` | Screen background |
| `mute` | `#F0EDE9` | Icon bubbles, image wells |
| `amber` | `#9A6412`, star `#B7791F` | Amber icons and text |
| `amberTint` | `#FFF4DF` (border `#F3DFB8`, text `#7A4E0B` / `#8A5A0E`) | To-do card, pending chips |
| `green` | `#15803D` | Positive amounts |
| `greenTint` | `#E4F4E9` (text `#166534`, border `#B9E0C5`) | Success chips, "Verified", value pill |
| `errorTint` | `#FBE9E9` (text `#9B1C1C`) | Rejected / under-review chips, error hero |
| `cameraDark` | `#141312` | Scanner screens, PDF viewer chrome |
| `pdfCanvas` | `#3A3734` | PDF viewer page background |
| `welcomeDark` | `#151312` | Welcome carousel |
| `idCard` | `#FAF6EF`, strip `#F4EEE4`, border `#E2DBD2` / `#E6DDD0`, dashed `#DDD3C5` | ID cards |
| Scheme banner | radial `#EC3A55` → `#C8102E` (46%) → `#9A0B23` | Home and Offers banners |
| Live pill | bg `#FDE68A`, text `#7A1020` | "LIVE SCHEME" |
| Eyebrow gold | `#FCD34D` | "PANTAN DHAMAKA" |
| Gold coin | radial `#FFF7D6` → `#FCE38A` → `#F2C14E` → `#E3A92E`, white 4 px border at 70% | 2× / +50 / NEW coin |
| Quick Access gradients | blue `#4C8DF6`→`#2563D9`, green `#34C27A`→`#15935A`, orange `#FFA53D`→`#F07A12` | Tiles |
| Overlay | `rgba(20,19,18,.55)` | Drawer and sheet scrims |

### 6.2 Typography

- **Family:** `theme.font.family`, default Plus Jakarta Sans. Weights used: 500, 600, 700 and **800** (headings and numbers are heavy).
- **Scale (dp):**
  - Hero titles 28 / 800.
  - Welcome headline 30 / 800, with letter-spacing −0.01em.
  - Top-bar title 20 / 800.
  - Section title (h2) 18 / 800.
  - Body 15–16.
  - Hints 13.
  - Eyebrow labels 11–13 / 800, uppercase, letter-spacing 0.1–0.14em.
  - Big numbers 40–56 / 800.
- **Indian number format** everywhere: `2,000`, `10,000`, `₹8,500`. Use `en-IN` grouping. Use `−` (U+2212) for negative amounts, as the HTML does.

### 6.3 Layout primitives

- Screen padding is 20 horizontal. Gaps between sections are 14–16.
- Card: white, 1 px `line` border, radius 20 (big cards 22–26), padding 18.
- **Primary button:** height 56, radius 16, red background, white 17 / 700 text, optional 22 dp icon on the left.
- **Secondary button:** white background, 1.5 `fieldBorder` border, ink text.
- **ActionBar** (bottom sticky area): white, top border, padding 14 / 20 / 22, gap 10.
- **App bar** (role home screens):
  - Red, with a 3-column grid of 48 | 1fr | 48 and padding 10 / 12.
  - Left: hamburger icon (28 dp), opens the Side Menu.
  - Centre: the **white Pantan lockup** (symbol plus PANTAN wordmark, height 40). Tapping it goes to that role's Home.
  - Right: bell icon with a yellow `#FFC53D` dot that has a 2 px red border. Opens Notifications.
- **Top bar** (inner screens): red, height 64, white back arrow in a 48 × 48 target, title 20 / 800, optional right slot. The dark variant (`#141312`) is used for scanner and PDF screens.
- **Tab bar:**
  - White, height 80, top border plus soft upward shadow, 5 columns.
  - Active tab: a 52 × 32 pill with `redTint` background, red icon and red 800 label.
  - Inactive tab: `ink2` icon and 700 label.
  - Centre tab: a **raised 62 dp red circle** with a 4 dp white border and red glow shadow, sitting 30 dp above the bar, with a red label underneath.
- **Status chips** (`StatusChip`): pill with 5 / 10 padding, 13 / 700 text and a 15 dp icon. Exact map:

| key | label | colours |
|---|---|---|
| credited | Credited | green |
| paid | Paid | green |
| approved | Approved | green |
| done | Completed | green |
| received | Points received | green |
| pending | Pending | amber (clock) |
| requested | Requested | amber |
| collecting | Collecting cash | amber |
| returning | Returning in 24 hrs | amber |
| review | Under review | errorTint (alert icon) |
| rejected | Rejected | errorTint (x) |
| cancelled | Cancelled | mute / ink2 (x) |

### 6.4 Illustrations and brand assets (port them from the HTML SVGs)

- **Pantan logo:**
  - The HTML contains a traced vector of the client's logo: the symbol, plus a lockup of symbol and wordmark. Build `PantanSymbol` and `PantanLockup` components with props `height` and `color`.
  - Where they're used: the white lockup sits on the red app bar and the splash. The red lockup is the side-menu header. Every small logo tile (white or red rounded square, 22–40 dp) uses the symbol.
  - Leave a TODO: *"Replace with the official vector logo from the client."*
- **Electrician hero:** an electrician with a yellow helmet, giving a thumbs-up, with the handwritten "Scan / Earn / Redeem" in **Kalam** and a red underline. It sits on the top edge of the red card below it on the Home screen.
- **Shop** (dealer home greeting) and **Truck** (distributor home greeting). The truck carries the Pantan symbol.
- **Welcome scenes 1–3:**
  1. Electrician at a distribution board.
  2. Phone scanning a product QR with a "+100" pop.
  3. Electrician at a dealer counter.
  
  Each figure fades out softly at the bottom with an SVG mask.
- **Product icons:** `switch`, `socket`, `mcb`, `wire`, `fan`, `acc`, used in tiles, PDF covers and offers.
- **QR mock**, the gold coin, and the hero badges: big check (green), clock (amber), undo (ink), alert (dark red), pause (ink), cash (amber), ₹ coin.

---

## 7. Navigation architecture

Route names = HTML screen IDs. Keep them, because QA maps the two 1 : 1.

```
RootNavigator
 ├─ Splash (auto-advances after 1.6 s → Welcome, or → role Home if a session exists)
 ├─ AuthStack: Welcome, Login, ForgotPassword, Language
 │    └─ SignupStack: SignupRole, SignupDetails{role}, OTP{role}, SignupElectrician, SignupDone,
 │                    SignupDealer, SignupReview (dealer ready), SignupDistributor,
 │                    SignupReviewDistributor (waiting), DistApproved
 ├─ ElectricianApp (stack)
 │    ├─ ElectricianTabs: Main(Home) · Catalogue(Products) · Scan(center) · Rewards · Profile
 │    └─ pushed: ManualCode, ScanResult, ClaimSubmitted, ScanError, Redeem, RedeemScan, RedeemConfirm,
 │               RedeemWaiting, RedeemDone, RedeemCancelled, RedeemDisputed, RedeemPaused, History,
 │               Notifications, + all Shared screens
 ├─ DealerApp (stack)
 │    ├─ DealerTabs: DealerHome · Catalogue · DealerScan(center "Scan") · DealerRewards · DealerProfile
 │    └─ pushed: DealerQR, DealerSettle, DealerSettleWaiting, DealerSettleDone, DealerSettleCancelled,
 │               DealerRequests, DealerRequestDetail, DealerCancelNotice, DealerReported, DealerHistory,
 │               DealerNotifications, + Shared
 └─ DistributorApp (stack)
      ├─ DistTabs: DistHome · Catalogue · DistQR(center "My QR") · DistRewards · DistProfile
      └─ pushed: DistRequests, DistRequestDetail, DistCancelNotice, DistReported, DistClaim, DistClaimDone,
                 DistHistory, DistNotifications, + Shared

Shared (role-aware, same component for all roles): Catalogue, CatalogueBrochure, Pdf{category},
  CategoryProducts, ProductDetail, Brochures, BrochureViewer, Offers, OfferDetail, Downloads,
  Help, ReportIssue, SocialMedia, About, Privacy, Terms, Language, EditProfile
SideMenu: custom animated drawer overlay (not a route), available on all role screens that show the AppBar.
```

**Rules:**

- **Shared screens show the logged-in role's tab bar and links.** For example, a dealer on Products sees the dealer tabs; "Home" goes to `DealerHome` and "Rewards" to `DealerRewards`.
- **Center tab:**
  - **Electrician:** Scan (camera icon in the bar) opens `Scan`.
  - **Dealer:** "Scan" opens `DealerScan` (scan distributor QR).
  - **Distributor:** "My QR" opens `DistQR`.
- **Tabs:** Home and Rewards are the role's own screens, Products is `Catalogue`, Profile is the role's profile. The active tab is highlighted correctly on every tab screen and on pushed screens that belong to that tab.
- **After login or sign-up completion,** reset the stack so Back can't return to auth.
- **Logout** (side menu or profile) clears the session, keeps the mock DB, and resets to `Login`.
- **Android hardware back:** closes the drawer, sheet or search first, then pops. On a tab root it exits after a "Press back again to exit" toast.
- **Success screens** (Done, Cancelled and so on): Back goes to the role's Home, not back into the flow.
- **Language** opened from Welcome returns to Welcome; opened from Profile or the Side Menu, it returns there.
- **Login screen role switch:** the role chosen in the segmented control decides which app opens. It must **never** depend on the previously logged-in role. (The prototype had this bug; it's fixed now. Don't reintroduce it.)

---
## 8. Shared building blocks (behaviour)

- **SchemeBannerCarousel** (Home, all roles):
  - Three slides from `api.getHomeBanners()`. Auto-advance every 4.5 s, pausing while touched. Swipeable.
  - Dots below: the active dot is a 22 × 8 red pill, the others are 8 × 8 `#CFC8C0`.
  - **Slide layout:**
    - Radial red card, radius 24, padding 16 / 16 / 16 / 18, red glow shadow, decorative translucent dots and a circle.
    - Top row: a yellow "● LIVE SCHEME" pill on the left and a translucent white pill on the right ("Ends in 6d 14h").
    - Middle row: on the left, the gold eyebrow (11 / 800, tracking 0.14), the title (25 / 800), and the subtitle (13 at 90% opacity). On the right, a 100 dp **gold coin** with the big text (e.g. "2×", red 40 / 800) and the small text ("POINTS").
    - Bottom: a full-width white pill CTA, height 48, with red 16 / 800 text and an arrow icon. Its background is a white radial with a faint cream glow in the centre.
  - **Seed slides:**

| # | Pill | Right pill | Eyebrow | Title | Subtitle | Coin | CTA | Target |
|---|---|---|---|---|---|---|---|---|
| 1 | LIVE SCHEME | Ends in 6d 14h | PANTAN DHAMAKA | Double Points Week | Switches & sockets par 2× points | 2× / POINTS | Scheme Dekho | `OfferDetail` (double-points) |
| 2 | NEW OFFER | Till 31 Oct | FESTIVE BONUS | +50 Bonus Points | October mein 10 products scan karo | +50 / BONUS | Offer Dekho | `OfferDetail` (festive) |
| 3 | NEW LAUNCH | 28 Sep | NEW RANGE | Modular Switches 2026 | Naya range, har scan pe points | NEW / RANGE | Catalogue Dekho | `PdfSwitches` |

  The "Ends in" text is computed live from the offer's `endsAt`.

- **PointsCard:**
  - White card with a 1.5 `#CFC6BB` border and radius 22.
  - Header: a star in a 30 dp amber bubble, "MY POINTS" (13 / 800, tracking 0.1), and a red "View Rewards ›" link to the role's Rewards.
  - Body: the big balance (40 / 800) plus "Points" (18 / 700, ink2), and a green value pill on the right. The pill reads "₹420 Value" for electricians and "₹2,000" for dealer and distributor.
  - Footer: a full-width green strip with a check and "+100 points added today" (role text: "+1,500 points today", "+2,000 points today"), linking to History.
  - Today's credit is computed. **Hide the footer if it's 0.**
- **ScanProductCard** (electrician home only): red card, radius 22, with a 64 dp translucent camera tile, "Scan Product" (22 / 800), "Scan the product QR to earn points", and a white round arrow button. Opens `Scan`.
- **TodoCard** (dealer and distributor home): amber card with an inbox icon tile, the title "1 redemption in progress" (pluralised), the subtitle "Nabil · give ₹500 cash at the counter", and a **red pill "View"** button. It's shown only when there's at least one incoming `HELD` redemption and opens the newest one's detail.
- **QrCta** (dealer home): a dark ink card with a mini QR in a white tile, "Show My QR" and "Electricians scan it to redeem points at your counter". Opens `DealerQR`.
- **QuickAccess** (all homes): the heading "Quick Access", then a 3-column grid of white tiles, each with a 46 dp gradient icon tile:
  - Product Catalogue (blue, grid icon) opens `Catalogue`.
  - Reward History (green, history icon) opens the role's History.
  - Latest Offers (orange, tag icon) opens `Offers`.
- **SideMenu** (drawer):
  - Slides in from the left over a scrim. Width 304, radius 0 / 26 / 26 / 0.
  - Header: the red Pantan lockup and a close (X) button.
  - **ID card** (off-white `#FAF6EF`): a red top strip with "ELECTRICIAN ID" / "DEALER ID" / "DISTRIBUTOR ID", a lanyard slot and "VERIFIED". Below it: an initials photo block (62 × 74), the name, the role and city line, and the mobile. Then a dashed divider and a `#F4EEE4` strip with "USER ID" plus the ID (PAN-10245 / DL-2231 / DS-0417) and a small QR.
  - **Menu rows** (40 dp icon bubble, label 16 / 700, chevron):
    - My Profile.
    - Language (value "English").
    - Electrician: **Scan / Add Points** (red accent bubble).
    - Dealer: **Scan Distributor QR** and **My QR Code**.
    - Distributor: **My QR Code**.
    - Schemes & Offers.
    - A divider.
    - Social Media, About Us, Privacy Policy, Terms & Conditions, Downloads.
  - Footer: **Logout** (red) and "Version 1.0".
- **Timeline** steps: done (green check circle and green line), now (amber clock ring), todo (dashed grey circle, grey text).
- **Hero** for result screens: a 104 dp tinted circle with a 72 dp solid inner circle and a white icon, a title (28 / 800) and a subtitle (16, ink2, max-width 300).
- **AmountPicker:**
  - A numeric field with a star icon, plus quick chips: electrician 100 / 250 / 500 / All, dealer 500 / 1,000 / All, distributor 2,000 / 5,000 / All.
  - The selected chip has a red border and red tint.
  - The field and chips stay in sync, the value is validated live, and the primary button label updates ("Request ₹2,000 Cash").
- **Toast:** dark pill at the bottom above the tab bar, 2.5 s. Used for: copied, saved, shared, submitted, errors.
- **Loading and error states:**
  - Every API-backed screen shows skeletons matching the layout while loading (mock latency 300–800 ms).
  - Errors show an inline card with a Retry button.
  - Buttons that trigger mutations show a spinner and are disabled while pending.

---

## 9. Screen-by-screen specification (all 90 prototype screens)

Copy every string from the HTML template of the same name. Below: purpose, key content, actions and API calls.

> **Note on variants:** the HTML duplicates some screens for each role: `SignupDetails` / `SignupDetailsDealer` / `SignupDetailsDistributor`, `OTP` / `OTPDealer` / `OTPDistributor`, `SideMenu` / `DealerSideMenu` / `DistSideMenu`, and `Notifications` / `DealerNotifications` / `DistNotifications`. Build **one parameterised component** and register the HTML names as routes or aliases where useful. `HomeCampaign` (a home variant with a static banner) and `PointsCard` (a component sheet) are **design references, not routes**.

### 9.1 Launch and auth

1. **Splash:**
   - Full red. Two large faint circle outlines in the background.
   - Centre: the white Pantan lockup (height ~104), then "ELECTRICAL ACCESSORIES" (12.5 / 800, tracking 0.2em), then a "REWARDS" translucent pill and "For electricians, dealers & distributors".
   - Bottom: 3 dots and "SCAN · EARN · REDEEM".
   - Auto-navigates after 1.6 s (tap to skip). Calls `api.getSession()`.
2. **Welcome:**
   - Full-bleed dark carousel with 3 slides. Auto-advance 3.5 s, swipe, and tappable dots (active one 22 × 6 white).
   - Layers, bottom to top: the scene illustration, a vertical dark gradient (35% at the top, clear in the middle, `#0E0D0C` at the bottom), the text, then the header and buttons.
   - Header: the logo tile, "Pantan Rewards", and a translucent "🌐 English" pill that opens `Language`.
   - Slides:
     1. "Scan. Earn. Redeem." / "The Pantan rewards app for electricians, dealers and distributors."
     2. "Points the moment you scan" / "Scan the QR on any eligible Pantan product. No waiting, no approvals."
     3. "Redeem at any dealer" / "Redeem from just 100 points. Scan the dealer's QR and get cash."
   - Buttons: **Create Account** (red) opens `SignupRole`; **Login** (outlined white) opens `Login`.
3. **Login:**
   - Red header with "Pantan Rewards" and "Welcome back / Login with your email or username."
   - Segmented control **Electrician | Dealer | Distributor** (selected: white pill, red text).
   - Fields: "Email or Username" (pre-filled in demo mode with `nabil` / `abc.electricals` / `pqr.distributors` for the chosen role), Password with an eye toggle, and "Forgot password?".
   - **Login** calls `api.login({role, identifier, password})` and resets to the role's Home.
   - Errors (inline under the fields):
     - Wrong credentials: "Incorrect username or password."
     - Account exists but with another role: "This account is registered as a Dealer. Switch the role above."
     - Distributor pending approval: route to `SignupReviewDistributor`.
   - Footer: "New to Pantan Rewards? **Create Account**".
   - **No OTP login.** Login is password-only (Firebase SMS quota reasons). OTP is used once, at sign-up.
4. **ForgotPassword:** "Reset your password" with an email field and **Send Reset Link**, which calls `api.requestPasswordReset(email)`, shows a toast "Reset link sent to …" and goes back. Info box: "Signed up without an email? Call Pantan support at 1800-XXX-XXXX…". The number comes from config.

### 9.2 Sign-up (4 steps, red `signup_head` with "Create account", "Step n of 4" and a 4-segment progress bar)

5. **SignupRole** (step 1):
   - "Who are you?" with three radio cards:
     - **Electrician**: "Scan Pantan products, earn points and redeem rewards".
     - **Dealer**: "Give cash for electricians' points, then redeem with your distributor".
     - **Distributor**: "Give cash for dealers' points, then claim them from Pantan".
   - Selected card: red border and red tint, with a filled dot on the right.
   - "Already have an account? Login". **Continue** opens SignupDetails with the role.
6. **SignupDetails** (step 2, same for all roles):
   - Fields: Full Name; Mobile Number (+91 prefix, 10 digits, hint "We will send a one-time code to verify this number."); Username (hint "You can login with your username or email."); Email (optional, "Needed to reset your password by email."); Create Password ("At least 8 characters, with a number."); Confirm Password.
   - Validate on submit, with inline errors.
   - **Send OTP** calls `api.sendSignupOtp(mobile)` and opens OTP.
   - Username taken: "This username is taken."
7. **OTP** (step 3):
   - "Verify your mobile" / "Enter the 6-digit code sent to +91 98765 43210" (the real entered number, formatted), with a "Change number" link.
   - Six boxes with auto-advance, backspace-to-previous, paste support, and Android SMS autofill (`textContentType="oneTimeCode"`, `autoComplete="sms-otp"`).
   - "Resend code in 00:30" countdown, then a "Resend code" link.
   - Info: "We only use OTP once, to confirm the number is yours. After that you login with your password."
   - **Verify & Continue** calls `api.verifySignupOtp`. Mock: any 6 digits pass except `000000`, which gives "Wrong code. Try again."
   - Next screen: electrician opens SignupElectrician, dealer opens SignupDealer, distributor opens SignupDistributor.
8. **SignupElectrician** (step 4):
   - "Where you work" / "This helps us show offers for your area. You can redeem at any dealer."
   - Fields: Pincode, City (two columns), State select (West Bengal, Jharkhand, Bihar, Odisha, Other), App Language select (English, हिन्दी, বাংলা).
   - Terms checkbox: "I agree to the Pantan Rewards Terms & Conditions", with the link opening `Terms`.
   - **Create Account** calls `api.registerElectrician` and opens SignupDone.
   - **No dealer link and no years-of-experience field.**
9. **SignupDone:**
   - Big green check, "Welcome, Nabil!" (first name), "Your account is ready. Scan Pantan products to start earning points."
   - Card with Electrician ID (generated `PAN-1xxxx`) and Username.
   - Amber note: "Points are added the moment you scan an eligible product."
   - **Start Scanning** opens Scan (inside the electrician app). **Go to Home** opens Main.
10. **SignupDealer** (step 4):
    - "Shop details" / "Your account is ready as soon as you link your distributor."
    - Fields: Shop Name, GSTIN (optional, 15-character validation), Shop Address, Pincode / City, State.
    - **Distributor ID** field (icon id; hint "Ask your distributor for this ID. A dealer can link to only one distributor.") with a debounced lookup through `api.lookupDistributor(id)`:
      - Found: a green card under the field with a truck icon, "PQR Distributors · Kolkata, Howrah, Hooghly" and "✓ Found".
      - Not found: a red hint, "No distributor found with this ID."
      - Distributor not yet approved: "This distributor is not active yet."
    - Terms checkbox.
    - **Create Account** is disabled until a distributor is found. It calls `api.registerDealer`, then opens SignupReview.
11. **SignupReview** (dealer account ready, **no approval**):
    - "You're all set!" / "Your dealer account is active. Show your QR to electricians so they can redeem points at your counter."
    - Card: Dealer code (generated `DL-xxxx`), Username, Distributor, Distributor ID.
    - **Show My QR** opens DealerQR. **Go to Home** opens DealerHome.
12. **SignupDistributor** (step 4):
    - "Business details" / "Pantan will verify these. You get your Distributor ID once approved."
    - Fields: Company Name, GSTIN (required), Office Address, Pincode / City, State.
    - **Service Area** chips with ×, plus a "+ Add district" button that opens an input sheet.
    - Terms checkbox.
    - **Submit for Verification** calls `api.registerDistributor`, then opens SignupReviewDistributor. **No Distributor ID field.** The admin issues it.
13. **SignupReviewDistributor:**
    - Amber clock hero, "Waiting for approval" / "The Pantan admin team is checking your business details. Your Distributor ID is issued once you are approved."
    - Timeline:
      - ✓ Account created (PQR Distributors · Distributor).
      - ✓ Mobile verified.
      - ◷ Approval by Pantan admin ("Usually takes [REVIEW TIME]").
      - ○ Distributor ID issued ("Share it with your dealers").
    - Card: Application ID `AP-xxxxx`, Role, Service area.
    - **Check Status** calls `api.getApplicationStatus(appId)`. Approved opens DistApproved. Still pending shows a toast "Still under review". **Back to Login**.
14. **DistApproved:**
    - Green check, "You're approved!" / "Pantan has issued your Distributor ID. Your account is now active."
    - The **DistributorIdCard** (see 9.5), Copy ID, and Share.
    - Info: "Dealers enter this ID when they sign up. Each dealer can link to only one distributor."
    - **Go to Home** logs in and resets to DistHome.

### 9.3 Electrician app

15. **Main (Home)**, top to bottom:
    1. AppBar.
    2. Greeting: "Hello, Nabil 👋" (22 / 800), with "Scan QR codes and earn rewards" (14.5 / 500, max-width 160) on the left and the electrician hero (≈181 × 110) on the right, overlapping the card below by 16.
    3. SchemeBannerCarousel.
    4. PointsCard.
    5. ScanProductCard.
    6. QuickAccess.
    7. TabBar (Home active).
    
    Pull-to-refresh refetches everything.
16. **Scan:**
    - Dark top bar "Scan Product" with a torch toggle on the right.
    - Dark camera area: a live `CameraView` inside a 290 × 290 rounded viewfinder (radius 28), with red corner brackets (5 px, 48 dp, rounded) and an animated red scan line with glow sweeping up and down.
    - Below: "Point your camera at the QR code on the product." (19 / 600, white) and a status pill "● Camera is on · Looking for QR…".
    - White bottom sheet: "QR code damaged or not scanning?" with **Enter Code Manually**, which opens ManualCode.
    - **Permission states:** not yet asked, then the request. If denied, show an explainer card with **Allow Camera** (open settings).
    - On a successful decode: haptic, then `api.verifyProductCode(payload)`.
      - OK: ScanResult.
      - `ALREADY_USED`: ScanError.
      - `NOT_ELIGIBLE` or `INVALID`: ScanError with the matching reason text.
    - **Demo mode only:** tapping the viewfinder simulates scanning the next unused demo product code.
17. **ManualCode:**
    - "Enter Code", with an illustration of the product label showing `PAN-MS16-0421`.
    - Field "Product Code" (auto uppercase; hint "Letters and numbers only. Dashes are optional.").
    - **Verify Code** follows the same handling as Scan. "Scan QR instead" goes back.
18. **ScanResult** ("Product Found"):
    - Green banner "QR code verified".
    - Product card: product image well, "PRODUCT NAME", "Pantan Modular Switch", "16 A · 1-Way · White". Tapping it opens ProductDetail.
    - Amber earn card: star bubble, "YOU WILL EARN", "+100 Points", "Worth ₹100". Show any offer multiplier, e.g. a "2× Double Points Week" tag when active.
    - Rows: Purchase Value ₹1,000; Product Code `PAN-MS16-0421`.
    - Info: "Points are added to your account instantly. No approval needed."
    - **Add 100 Points** calls `api.claimProductPoints(qrId)` and opens ClaimSubmitted. "Scan a different product" goes back to Scan.
19. **ClaimSubmitted** ("Points Added!"):
    - Big check, green pill "+100 Points", "Added to your account for Pantan Modular Switch."
    - NEW BALANCE card: "520", "Points · Worth ₹520".
    - Rows: Product, Date.
    - Amber nudge "You can now redeem ₹500!", shown only when the balance is at least 100 (show the largest round-hundred amount).
    - **Redeem Now** opens Redeem. **Scan Another Product** opens Scan.
20. **ScanError:**
    - Red x hero, "QR code already used" / "Points for this product were already added on 18 Sep. Each QR code can be used only once." The date comes from the code record. For not-eligible or invalid codes, use the matching title and body.
    - "Other reasons a scan may fail" list.
    - "Think this is a mistake? Get help" opens Help.
    - **Scan Again** and **Back to Home**.
21. **Rewards** (tab):
    - AppBar, then the title "My Rewards".
    - Balance card: ₹ coin, "MY POINTS", the big number (56 / 800), "Points · Worth ₹X".
    - **Redeem Points** (gift icon) opens Redeem. Disabled under 100, with the text "Earn N more points to redeem".
    - "Minimum 100 points to redeem".
    - "How it works": three steps with red arrows (Scan product → Points added instantly → Redeem at any dealer). The third icon is in a red bubble.
    - "Recent Activity" with "See all" (opens History), showing the last 3 ledger items with status chips.
    - If an own redemption is in `HELD`, show a pinned amber card at the top: "₹500 on hold at ABC Electricals · Collect your cash". It opens RedeemWaiting.
22. **Redeem** ("Redeem Points"):
    - "AVAILABLE 520 Points · Worth ₹520".
    - AmountPicker (default 500, or the max if lower). Note: "Minimum 100 points · 1 point = ₹1".
    - "How it works" numbered card: Choose the amount → Scan the dealer's QR → Collect your cash.
    - **Scan Dealer's QR** opens RedeemScan with the amount.
    - Validation: at least 100, at most the available balance, whole numbers only.
23. **RedeemScan:**
    - Dark scanner (same look as Scan), with a pill "★ Redeeming 500 points · ₹500".
    - Hint: "Scan the Pantan QR code at the dealer's counter."
    - Bottom sheet: "Dealer's QR not scanning?" with **Enter Dealer Code**, which opens an input sheet for `DL-xxxx`.
    - The decode calls `api.resolvePartnerQr(payload, 'DEALER')`:
      - OK: RedeemConfirm.
      - `PAUSED`: RedeemPaused.
      - `INVALID` (or scanning a product or distributor QR): an inline error toast, "This is not a Pantan dealer QR."
24. **RedeemConfirm** ("Confirm Redemption"):
    - Green "Dealer verified" banner.
    - Party card: an "AE" rounded avatar, "ABC Electricals", "Dealer · DL-2231 · Burrabazar, Kolkata".
    - Big amount card: "YOU GET CASH ₹500", "500 points will be held for ABC Electricals".
    - Rows: Points used, Balance after.
    - Info (shield): "Your points are held until you confirm you got the cash. No cash? Cancel and they come straight back."
    - **Request ₹500 Cash** (send icon) calls `api.createRedemption({partnerId, points})` and opens RedeemWaiting. "Cancel" goes back to Rewards.
25. **RedeemWaiting** ("Collect your cash"):
    - Amber cash hero, "Take ₹500 from ABC Electricals, then tap **I Got the Cash**."
    - Amount card "FROM ABC ELECTRICALS ₹500 · 500 points on hold".
    - Timeline: ✓ Request sent ("ABC Electricals can see it. No approval needed"), ◷ Collect ₹500 cash ("At the counter"), ○ Tap I Got the Cash ("Points move to ABC Electricals").
    - Info: "No cash? Tap Cancel and your points come back within 24 hours. If you forget to tap, it completes on its own after **2 hours**." The hours come from config `AUTO_COMPLETE_HOURS`.
    - **I Got the Cash** calls `api.confirmCashReceived(id)` and opens RedeemDone.
    - **Cancel · No Cash** shows a confirm sheet ("Cancel this redemption?"), then `api.cancelRedemption(id)`, then RedeemCancelled.
    - Refetch the redemption every 10 s. If it changed state elsewhere (auto-complete or the demo panel), navigate to the matching result.
26. **RedeemDone:**
    - Green check, "₹500 Redeemed!" / "You confirmed you got ₹500 cash."
    - Rows: Status (Completed chip), Paid by, Transaction ID `RD-xxxxx`, Date, Points left.
    - **Done** opens Main. **View Reward History** opens History.
27. **RedeemCancelled:**
    - Undo hero, "Redemption cancelled" / "Your **500 points come back in 24 hours**, unless ABC Electricals reports that they gave you cash."
    - Rows: Status (Returning in 24 hrs), Points returning +500, Back by (computed, e.g. "Tomorrow, 4:30 PM"), Balance now, Balance after.
    - Shield info: "Cancelling after taking cash is fraud. Reported cancellations are checked by Pantan and can get an account blocked."
    - **Try Another Dealer** opens RedeemScan with the same amount (if it's still affordable, otherwise Redeem). **Back to Home**.
28. **RedeemDisputed** ("Under review"):
    - Alert hero, "ABC Electricals says they gave you ₹500. Your 500 points are frozen while Pantan checks."
    - Timeline: cancelled by you → dealer reported → Pantan is checking ("Usually takes [REVIEW TIME]") → Decision.
    - Rows: Status (Under review), Request ID, Points frozen.
    - **Tell Us Your Side** opens ReportIssue, pre-filled with category Redemption and the request ID. **Back to Home**.
    - Reached from the notification "Redemption Under Review", from History, or from the Rewards pinned card.
29. **RedeemPaused** ("Not taking redemptions"):
    - Pause hero, "ABC Electricals has paused redemptions right now. Your points have not moved."
    - Party card. Info: "Try another Pantan dealer nearby, or come back later."
    - **Scan Another Dealer** opens RedeemScan. **Back to Rewards**.
30. **History** ("Reward History"):
    - Filter pills **All / Earned / Redeemed** (selected: ink background, white text).
    - Month section headers ("September 2026").
    - Rows: icon bubble (star for earn, gift for redeem), title, subtitle, date, points on the right (green "+", ink "−", strikethrough grey for cancelled or rejected) and a status chip.
    - Infinite list from `api.getLedger({filter, cursor})`. Tap a redemption to open its result or status screen.

### 9.4 Dealer app

31. **DealerHome**, top to bottom:
    1. AppBar.
    2. Greeting: "Hello 👋" / "ABC Electricals" (22 / 800, two lines) and "Give cash, earn points", with the **shop illustration** (≈158 × 94).
    3. Banners.
    4. PointsCard (2,000, "₹2,000", "+1,500 points today").
    5. TodoCard (for example "1 redemption in progress · Nabil · give ₹500 cash at the counter · **View**", which opens DealerRequestDetail).
    6. QrCta.
    7. QuickAccess.
    8. TabBar (center "Scan").
32. **DealerScan** (center tab):
    - Dark scanner "Scan Distributor's QR", with a pill "★ You have 2,000 points · ₹2,000".
    - Hint: "Scan the Pantan QR code of PQR Distributors."
    - Bottom sheet: "Only your linked distributor's QR will work." with **Enter Distributor ID**.
    - `api.resolvePartnerQr(payload, 'DISTRIBUTOR')`:
      - OK, linked distributor: DealerSettle.
      - `NOT_LINKED`: an error sheet, "This is not your linked distributor (PQR Distributors · DS-0417)."
      - `PAUSED`: a pause sheet.
33. **DealerSettle** ("Redeem with Distributor"):
    - "Distributor verified" banner and a party card ("PQ", "PQR Distributors", "Distributor · DS-0417 · Kolkata").
    - AmountPicker with 500 / 1,000 / All, default All.
    - "✓ No minimum. You have 2,000 points." and the hold info box.
    - **Request ₹2,000 Cash** calls `api.createRedemption` and opens DealerSettleWaiting.
34. **DealerSettleWaiting**, **DealerSettleDone** and **DealerSettleCancelled:** the same components as screens 25, 26 and 27, with distributor copy (see the HTML). Transaction IDs are `ST-xxxx`. The cancelled screen's "Scan Again" opens DealerScan.
35. **DealerQR** ("My QR Code"):
    - A **"Taking redemptions" switch card** (green when on). Its sublabel reads "Customers can scan and redeem now" or "Paused. Scans will be turned away". It calls `api.setTakingRedemptions(bool)`.
    - QR card: the red logo tile and "PANTAN REWARDS", a **real QR** (200 dp, 12 dp padding, bordered) encoding the dealer payload, "ABC Electricals", "Dealer code DL-2231", and **Share** (shares the QR image plus text) and **Download** (saves the PNG to the gallery, then shows a toast).
    - When paused: the QR fades to 25% opacity and a dark "⏸ Paused" pill sits over it.
    - Text: "Electricians scan this to redeem points. Give them the cash shown on their phone."
    - Amber alert (only when on and there's an in-progress redemption): "Nabil is redeeming ₹500 · Give ₹500 cash at the counter · View". It opens DealerRequestDetail.
    - Row "Today: 3 redemptions · ₹2,000" opens DealerRequests.
    - Keep the screen awake while it's open (`expo-keep-awake`), and raise brightness if possible.
36. **DealerRequests** ("Redemptions"):
    - Intro: "Electricians who scanned your QR. Points come to you when they confirm they got the cash."
    - Sections "IN PROGRESS" and "TODAY" / "EARLIER", built from `PersonRow` (initials avatar, name, "PAN-10245 · 4:20 PM", amount and chip).
    - In progress opens DealerRequestDetail. Cancelled ("Cancelled · tap to report") opens DealerCancelNotice. Completed opens DealerHistory.
37. **DealerRequestDetail** ("Redemption"):
    - Party card (Nabil, "Electrician · PAN-10245 · +91 98765 43210").
    - Amber "◷ Waiting for Nabil to confirm".
    - Amount card "GIVE CASH ₹500 · Nabil is redeeming 500 points".
    - Rows: Request ID, Time, Status (Collecting cash).
    - Info: "Nothing to approve. Give ₹500 cash and the points come to you as soon as Nabil taps I Got the Cash."
    - **Done** goes back. "Report a problem" opens ReportIssue.
    - **There is no approve or reject button.**
38. **DealerCancelNotice** ("Redemption Cancelled"):
    - Party card (Arup Sen), grey "↺ Arup cancelled · says no cash was given".
    - Amount card "CANCELLED ₹1,000 · 1,000 points return to Arup in 23:41 hrs". The countdown is live.
    - Rows: Request ID, Status (Returning in 24 hrs).
    - Info: "Didn't give cash? Nothing to do. Gave him cash? Tap below and Pantan will freeze the points and check."
    - **I Gave Cash · Report** shows a confirm sheet, then `api.reportCashGiven(id)`, then DealerReported. "Close" goes back.
    - Disabled after the window expires ("Report window closed").
39. **DealerReported** ("Reported to Pantan"):
    - Check hero, "1,000 points are frozen. Pantan will check with you and Arup Sen, then decide."
    - Timeline. Info: "Keep any proof handy, like a bill, a photo or a witness at the counter."
    - **Back to Redemptions** and **Go to Home**.
40. **DealerRewards** (tab):
    - Balance card with **Scan Distributor QR**, which opens DealerScan. Note: "No minimum. Only with PQR Distributors."
    - How it works: Electrician scans your QR → Give cash, get points → Scan distributor's QR.
    - Recent Activity.
41. **DealerHistory:** the same as screen 30, with dealer ledger items (for example "From Nabil · Gave ₹500 cash", "Redeemed with PQR Distributors · Got ₹2,000 cash · ST-5521", and "Request Cancelled · Arup Sen · Cancelled by electrician").
42. **DealerProfile:**
    - Same layout as Profile (screen 49). Header: "AE", "ABC Electricals", green "Verified Dealer".
    - Rows: Owner (Amit Shaw), Mobile Number, Dealer code (DL-2231), Distributor (PQR Distributors (DS-0417)), Location (Burrabazar, Kolkata).
    - Options and footer are the same as the electrician's.
43. **DealerNotifications:** the shared Notifications screen with dealer items (see the seed data).

### 9.5 Distributor app

44. **DistHome**, top to bottom:
    1. AppBar.
    2. Greeting: "Hello 👋" / "PQR Distributors" / "Pay dealers, claim later", with the **truck illustration**.
    3. Banners.
    4. PointsCard (8,500, "+2,000 points today").
    5. TodoCard ("ABC Electricals · give ₹2,000 cash").
    6. **DistributorIdCard**.
    7. QuickAccess.
    8. TabBar (center "My QR").
45. **DistributorIdCard:**
    - Off-white card (radius 18, shadow).
    - Red strip: white logo tile, "DISTRIBUTOR ID", lanyard slot, "VERIFIED" with a shield.
    - Body: "PQ" photo block (64 × 76), "PQR Distributors", "Sanjay Bose · Owner", "Kolkata, Howrah, Hooghly", green "Issued by Pantan · 24 Sep 2026", and a small holographic conic-gradient seal with the Pantan symbol at the top right.
    - Dashed divider, then a strip with "ID NUMBER" and **DS-0417** (26 / 800, tracking 0.1, tabular numbers) and a 46 dp QR.
    - Below the card: "Share this ID with your dealers. They enter it when they sign up."
    - **Copy ID** copies to the clipboard, then a toast "Distributor ID copied". **Share** opens the share sheet with "Join Pantan Rewards as my dealer. Use Distributor ID DS-0417 when you sign up."
46. **DistQR:** the same as DealerQR, with "PQR Distributors", "Distributor ID DS-0417", "Your dealers scan this to redeem points…", the alert "ABC Electricals is redeeming ₹2,000", and the row "This week: 3 redemptions · ₹6,000".
47. **DistRequests**, **DistRequestDetail**, **DistCancelNotice** and **DistReported:** mirror the dealer screens 36–39, with dealer counterparties (ABC Electricals DL-2231, Sen Lighting DL-2187, Kumar Electric House DL-2154).
48. **DistRewards:** the balance card with **Claim from Pantan**, which opens DistClaim. Note: "No minimum. Pantan admin approves every claim." Steps: Dealer scans your QR → Give cash, get points → Claim from Pantan.
49. **DistClaim** ("Claim from Pantan"):
    - "AVAILABLE TO CLAIM 8,500 Points · Worth ₹8,500".
    - AmountPicker with 2,000 / 5,000 / All, default All. "✓ No minimum. Claim any amount."
    - Dashed **Attach invoice (PDF or photo)** button, using a document or image picker. After picking, show the file chip with remove.
    - Info: "The Pantan admin team reviews every claim on the admin portal. Points leave your account only after Pantan approves and pays."
    - **Submit Claim** calls `api.createClaim({points, invoice})`, then DistClaimDone. Make the invoice required, but allow skipping in demo mode.
50. **DistClaimDone** ("Claim submitted"):
    - "The Pantan admin team will review your claim and pay ₹8,500 to your registered bank account."
    - Rows: Points, Amount, Claim ID `CL-xxxx`.
    - Timeline: ✓ Claim submitted, ◷ Pantan admin review, ○ Payment to your bank, ○ Points deducted.
    - **View Claims** opens DistHistory. **Go to Home**.
51. **DistHistory:** the same as screen 30, with claims ("Claim to Pantan · CL-0937 · Under review", chip Pending) and dealer credits.
52. **DistProfile:** "PQ", "PQR Distributors", "Verified Distributor". Rows: Contact (Sanjay Bose), Mobile, Distributor ID, Service area, Bank account (XXXX 4471).
53. **DistNotifications:** distributor items.

### 9.6 Shared content screens (role-aware)

54. **Catalogue** (Products tab, title "Products"), top to bottom:
    1. **Search bar**: 52 tall, radius 16, search icon, placeholder "Search categories, e.g. fan, MCB", and a clear (×) button when there's text. It filters by name **and keywords**:
       - Switches: switch, modular, 1-way, 2-way, bell.
       - Sockets: socket, plug, usb, 3-pin, universal.
       - MCBs: mcb, breaker, circuit, rccb, db.
       - Wires: wire, cable, fr, frls, copper.
       - Fans: fan, ceiling, bldc, exhaust, wall.
       - Accessories: plate, regulator, box, indicator.
    2. **"Category PDFs"**, with a count on the right while searching ("1 category").
    3. A 2-column grid of **CategoryPdfTile**: an 80 tall `mute` image well with a 48 dp product icon and a white "📄 PDF" tag at the top left; then the name (17 / 800), "Updated 18 Sep", and a chevron.
    4. Empty state when nothing matches: "No category matches "xyz"" / "Try the full catalogue below, it has every product."
    5. **"All Products Brochure"**, then the **CatalogueHeroCard**: a dark radial card with two tilted mini brochure covers on the right ("Pantan · 2026" red strip; FANS, ALL PRODUCTS), "Product Catalogue 2026", "All 6 categories · 64 pages", "Updated 21 Sep · 18.4 MB", and a white "👁 Tap to view" pill. The whole card opens CatalogueBrochure.
55. **PDF viewer:** `CatalogueBrochure` plus six category routes `PdfSwitches`, `PdfSockets`, `PdfMCBs`, `PdfWires`, `PdfFans`, `PdfAccessories`. One `PdfViewer` component.
    - **Dark header:** back, title ("Switches Catalogue") with "Page 1 of 16" under it, a **search icon** button and a **download** icon button.
    - **Search** (subtle; appears only after tapping the icon):
      - A slim bar slides in under the header: a field "Search in this PDF" with autofocus, the match count ("2 of 3", or red "No results"), up and down buttons, and a close (×) button.
      - All matches are highlighted in yellow `#FDE68A`. The current match is orange `#F59E0B` and is scrolled into view.
      - Enter jumps to the next match.
      - Search runs over the page text from the data: title, features and table rows.
    - **Meta strip** (dark): clock, "Last updated **18 Sep 2026**", size "4.2 MB", and a green "✓ LATEST" pill.
    - **Pages** on a `#3A3734` canvas, rendered as native views that match the HTML exactly:
      - Page 1: a red header with "Pantan", the eyebrow "PRODUCT RANGE 2026", the category title, and a white product tile overlapping the bottom edge. Then "Key features" bullets and three product thumbnails.
      - Page 2: "Range & codes" table (PRODUCT / RATING / CODE) and "Page 2 of N".
      - The pages support pinch-zoom (wrap them in a zoomable ScrollView) and the zoom buttons.
    - **Bottom bar:**
      - Category PDFs: Zoom out, Zoom in, Share, white **Download**.
      - Main catalogue: Zoom in, Share, red **Download PDF**.
      - Download copies the bundled sample PDF to device storage and offers "Open" through the share sheet. Share uses `expo-sharing`.
    - Phase 2 will render real PDFs from Storage (see Section 13).
    - **Data (exact):**

| Route | Title | Pages | Size | Updated | Features | Range rows (product · rating · code) |
|---|---|---|---|---|---|---|
| PdfSwitches | Switches | 16 | 4.2 MB | 18 Sep 2026 | Silent, smooth operation · Fits all Pantan modular plates · 6 A and 16 A options | Modular Switch 1-Way · 6 A · PAN-MS06; Modular Switch 1-Way · 16 A · PAN-MS16; 2-Way Switch · 6 A · PAN-TW06; Bell Push · 6 A · PAN-BP06 |
| PdfSockets | Sockets | 12 | 3.1 MB | 02 Sep 2026 | Child-safe shutters · Universal pin support · 6 A and 16 A options | 3-Pin Socket · 6 A · PAN-SK06; 3-Pin Socket · 16 A · PAN-SK16; Universal Socket · 13 A · PAN-US13; USB Socket · 2.4 A · PAN-USB2 |
| PdfMCBs | MCBs | 10 | 2.8 MB | 26 Aug 2026 | 10 kA breaking capacity · B and C curve · Single to four pole | MCB SP · C Curve · 16 A · PAN-MC16; MCB SP · C Curve · 32 A · PAN-MC32; MCB DP · C Curve · 40 A · PAN-MD40; RCCB 4P · 63 A · PAN-RC63 |
| PdfWires | Wires | 8 | 1.9 MB | 10 Sep 2026 | FR and FRLS insulation · 99.97% pure copper · 90 m coils | FR Wire · 1.0 sq mm · PAN-FR10; FR Wire · 1.5 sq mm · PAN-FR15; FR Wire · 2.5 sq mm · PAN-FR25; FRLS Wire · 4.0 sq mm · PAN-FL40 |
| PdfFans | Fans | 14 | 5.6 MB | 21 Sep 2026 | High air delivery · BLDC energy-saving range · 2-year warranty | Ceiling Fan · 1200 mm · PAN-CF12; BLDC Ceiling Fan · 1200 mm · PAN-BF12; Wall Fan · 400 mm · PAN-WF40; Exhaust Fan · 225 mm · PAN-EF22 |
| PdfAccessories | Accessories | 9 | 2.2 MB | 15 Aug 2026 | Plates, boxes and regulators · Matching modular finish · Easy install | Cover Plate · 4 Module · PAN-CP04; Fan Regulator · Step type · PAN-FR02; Metal Box · 6 Module · PAN-MB06; Indicator · Red · PAN-IN01 |
| CatalogueBrochure | Product Catalogue 2026 (cover title "Product Catalogue", eyebrow "COMPLETE RANGE · 2026") | 64 | 18.4 MB | 21 Sep 2026 | Switches, sockets, MCBs, wires, fans · Codes, ratings and pack sizes · All 6 categories in one PDF | The first 2 rows of each category |

56. **CategoryProducts** (secondary): title "Switches", "24 products", and product rows (Pantan Modular Switch 16 A, 1-Way · White, "Earns points"…). Each row opens ProductDetail. Reachable from ProductDetail's category chip.
57. **ProductDetail** (secondary):
    - Image card with dots, a "Switches" chip, "Pantan Modular Switch 16 A", the amber "Earn reward points on this product", and the description.
    - Specifications grid (Current rating 16 A, Voltage 240 V AC, Type 1-Way, Colour White, Material Polycarbonate, Size 1 Module).
    - Brochure row "Modular Switches Range · PDF · 12 pages", which opens PdfSwitches.
    - Reachable from the ScanResult product card.
58. **Brochures** (secondary):
    - Filter chips: All, Switches, MCBs, Wires, Fans, Sockets.
    - Five brochure cards, each with a cover thumbnail, category, title, "PDF · 12 pages · 4.2 MB" and View Brochure:
      - Modular Switches Range (12 pages, 4.2 MB).
      - MCB & Distribution Boards (16, 5.8 MB).
      - FR House Wires (8, 2.1 MB).
      - Ceiling & Wall Fans (20, 7.4 MB).
      - Sockets & Plates (10, 3.3 MB).
    - Reachable from Downloads (a header link "All brochures").
59. **BrochureViewer:** reuse `PdfViewer`.
60. **Offers** ("Offers & Updates"):
    - Top bar with a gold "★ {live balance} pts" pill that opens the role's Rewards. **Use the real balance of the logged-in user.** The HTML shows a static 420.
    - Horizontal filter chips **All · Offers · New Products · Updates** (selected: red filled).
    - **Hero scheme card**, the same as the banner, with "1/3" and a **live countdown** "SCHEME ENDS IN 06 DAYS : 14 HRS : 32 MIN" (54 dp translucent boxes, ticking every minute). CTA "Scheme Dekho" opens OfferDetail. Dots below.
    - **"Aapke liye offers"** with "Sab dekho" (switches the filter to Offers):
      - **OfferCard** "Offer" (red tag tile, pink tag): "Festive Bonus: +50 Points", 19 Sep, "Scan 10 eligible Pantan products in October.", a **progress bar** (amber→red gradient) "4/10 scans" (progress comes from the user's scans in the window) and "Know more →".
      - "Reward Campaign" (gold award tile): "Wire Month is back", 02 Sep, "Extra points on every eligible house wire coil."
    - **"Naye products"** with "Sab dekho" (switches the filter to New Products):
      - "Modular Switch Range 2026", 28 Sep, "Catalogue dekho →", which opens PdfSwitches.
      - "Pantan Fan Regulator", 22 Sep, which opens PdfAccessories.
    - **"Updates"** list card, each item with a red dot if new or grey if old:
      - "New Pantan modular switch range launched", 28 Sep, opens PdfSwitches.
      - "Points redemption window extended", 15 Sep.
      - "App now available in Bangla & Hindi", 15 Sep, opens Language.
    - The filter shows or hides sections: Offers = hero plus offers; New Products = products; Updates = updates.
61. **OfferDetail:** the HTML layout. A red hero with "ENDS IN 6 DAYS", the title, the subtitle, "Valid 20–30 Sep 2026" and the coin; rows Eligible products, Reward, Where; "How to take part" (3 steps); the rules text with a link to Terms; **Start Scanning** (electrician opens Scan; dealer and distributor see "Show My QR" or Products as fitting). The content is driven by the offer ID.
62. **Notifications:**
    - Top bar with a "Mark all read" action (it changes to "All read").
    - Sections TODAY / EARLIER. Unread items are white cards with bold titles and a red dot; read items are flat.
    - Each item has a tinted icon bubble, title, body and time, and **deep-links** to the related screen.
    - New items are generated by app actions (Section 11.5).
63. **Profile** (electrician; dealer and distributor variants above):
    - Header card: an "N" avatar (60, radius 50%), "Nabil" (20 / 800), a green pill "🛡 Verified Electrician", and an edit button that opens EditProfile.
    - Info card: Mobile Number (masked "+91 XXXXX XXXXX"), Electrician ID, Location.
    - Options card: Edit Profile, Reward History, Language (English), Help & Support, Terms & Conditions, **Logout** (red).
    - Footer: "Pantan Rewards · Version 1.0". Five taps on it unlock the Demo Panel.
64. **EditProfile:** avatar with "Change photo" (image picker); Full Name; Mobile (locked, green "Verified" badge; hint "To change your number, contact support."); Email; Pincode / City; State. **Save Changes** calls `api.updateProfile`, shows a toast and goes back.
65. **Language:** "Choose the language you want to use in the app." with three radio cards: "A English", "অ বাংলা · Bangla", "अ हिन्दी · Hindi". **Save Language** calls i18n `changeLanguage`, persists the choice and goes back. The whole app re-renders in that language.
66. **Help** ("Help & Support"):
    - "How can we help you today?"
    - A red **Call Support** card ("1800-XXX-XXXX · Toll free", which opens the dialer via `tel:`). "Support hours: Mon–Sat, 9 AM – 7 PM" comes from config.
    - **Common Questions** accordion (one item open at a time, rotating chevron) with these 9 FAQs, verbatim from the HTML:
      1. How do I earn points?
      2. Do I need anyone to approve my points?
      3. Why was my scan not accepted?
      4. When can I redeem my points?
      5. How do I get my reward money?
      6. What if the dealer has no cash?
      7. Am I linked to one dealer?
      8. How do I reset my password?
      9. The QR code will not scan
    - "Report a problem with a claim" opens ReportIssue.
67. **ReportIssue:** "What is the problem about?" chips (Points not added, QR not scanning, Redemption, Other); a "Tell us what happened" multiline field; "Add a photo of the product" (image picker); **Submit** calls `api.submitIssue`, shows a toast "Ticket #T-xxxx created. We'll call you within 24 hours." and goes back. Accepts pre-fill params.
68. **SocialMedia:** intro text and 4 rows with **Follow** buttons that open URLs from config: YouTube "Product demos and how-to videos", Facebook "Offers, events and news", Instagram "New launches and site photos", WhatsApp Channel "Instant alerts for new schemes".
69. **About:** red brand card (logo, "Pantan Rewards", "Version 1.0"), "About Pantan" (company text from config), "About this app" (verbatim), and links to Help, Privacy and Terms.
70. **Privacy** and **Terms:** a top bar, "Last updated: {date}", an amber "Sample text…" banner (hidden when real content is set in config), then the sections verbatim from the HTML. Terms must include **"Cancelling a redemption"**.
71. **Downloads:**
    - Intro text and 5 document cards: PDF tile, title, "2.1 MB · Added 20 Sep", and **Download** or **Open** (if already downloaded) plus **Share**.
    - Documents: Pantan Rewards Scheme Guide; Double Points Week – Offer Leaflet; Product Catalogue 2026; Modular Switches Brochure; Safe Wiring Checklist.
    - The download state persists. Also add a header link "All brochures", which opens Brochures.

---
## 10. Business rules (implement them in `src/api/mock/rules.ts` as pure, unit-tested functions)

### 10.1 Points and scanning

- 1 point = ₹1. Points are integers.
- Each **physical product QR** is unique and can be used **once**. Scanning it credits the SKU's points **instantly**, with no approval.
- Active offers apply multipliers. For example, *Double Points Week* gives 2× on the Switches and Sockets categories between its `startsAt` and `endsAt`. Show the multiplier on ScanResult and in the ledger subtitle.
- Campaign progress ("Scan 10 eligible products in October": +50 bonus on reaching 10) is tracked per user. The bonus is credited automatically as a ledger item, "Festive Bonus".
- **Errors:**
  - `ALREADY_USED` (with the date it was used and, if it was you, "by you").
  - `NOT_ELIGIBLE` (the product isn't in the rewards program).
  - `INVALID` (not a Pantan QR).
  - `WRONG_ROLE`: only electricians can scan products. The dealer and distributor scanners only accept partner QRs.

### 10.2 Redemption: one engine for both electrician→dealer and dealer→distributor

| | Electrician → Dealer | Dealer → Distributor |
|---|---|---|
| Who can be scanned | **Any** active dealer | **Only the dealer's linked distributor** |
| Minimum | **100 points** | **None** (≥ 1) |
| Maximum | Available balance | Available balance |
| ID prefix | `RD-` | `ST-` |

**State machine:**

```
                ┌──────────── confirmCashReceived (redeemer) ───────────┐
createRedemption│                                                        ▼
   ──► HELD ────┼── auto after AUTO_COMPLETE_HOURS (default 2) ──► COMPLETED   (receiver +points)
                │
                └── cancelRedemption (redeemer) ──► CANCELLED_RETURNING (24 h window, points stay held)
                                                        │                     │
                                       24 h pass, no report             reportCashGiven (receiver, within 24 h)
                                                        ▼                     ▼
                                                    RETURNED              DISPUTED (frozen)
                                               (redeemer +points)            │  admin resolves (Phase 2 portal; demo panel in Phase 1)
                                                                             ├─► RESOLVED_RECEIVER (receiver +points)
                                                                             └─► RESOLVED_REDEEMER (redeemer +points)
```

- **On create:** the redeemer's `available` goes down by `points` and their `onHold` goes up by the same amount. **The receiver's balance doesn't change** until the redemption is completed.
- **The receiver never approves or rejects.** The receiver's only action is **"I Gave Cash · Report"**, and only in `CANCELLED_RETURNING`, within 24 h.
- **Paused receiver:** if `takingRedemptions == false`, `resolvePartnerQr` returns `PAUSED` and no redemption is created.
- At most **one `HELD` redemption per redeemer at a time** (prevents double-dipping). If one exists, the Redeem screen shows "Finish your current redemption first" and links to it.
- **Fraud flags** (data only in Phase 1): count each user's cancels that were reported. Admin rules come in Phase 2.
- **Wallet fields:**
  - `available` (spendable).
  - `onHold` (HELD + CANCELLED_RETURNING).
  - `frozen` (DISPUTED).
  - `inClaims` (distributor's pending claims).
  - `todayEarned`.

### 10.3 Distributor claims

- No minimum. Points are reserved when submitted: `available` goes down and `inClaims` goes up.
- Statuses: `SUBMITTED → UNDER_REVIEW → APPROVED → PAID` (points permanently deducted) or `REJECTED` (points returned).
- An invoice attachment is required (it can be skipped in demo mode).

### 10.4 Accounts and onboarding

- **Electrician:** active immediately. ID `PAN-` plus 5 digits. Not linked to anyone.
- **Dealer:** must enter a valid, **approved** Distributor ID. It links to **exactly one** distributor (changing it is admin-only in Phase 2). Active immediately. ID `DL-` plus 4 digits.
- **Distributor:**
  - Starts as `PENDING_APPROVAL` with application ID `AP-` plus 5 digits.
  - The admin approves, the system generates the Distributor ID `DS-` plus 4 digits, and the account becomes `ACTIVE`.
  - A pending distributor who logs in sees `SignupReviewDistributor`.
- **Login:** username **or** email, plus a password, plus a role. The role must match the account's role.
- **OTP:** only at sign-up, to verify the mobile number.
- **Usernames:** lower-case, 3–20 characters `[a-z0-9._]`, unique. **Mobile:** 10 digits, starting 6–9.

### 10.5 Formatting

- Money is shown as `₹` plus `en-IN` grouping. Points use the same grouping, followed by "Points".
- **Dates:** "Today, 4:20 PM", "Yesterday", "24 Sep", "24 Sep, 11:42 AM", "24 Sep 2026". Month section headers read "September 2026".
- **Countdowns:**
  - "23:41 hrs" for return windows.
  - "Ends in 6d 14h" for banners.
  - DD / HRS / MIN boxes on the Offers hero.

---

## 11. Data layer and mock API (the Phase 2 contract)

### 11.1 The contract: `src/api/types.ts`

Screens call **only** hooks, the hooks call **only** `api` (from `src/api/index.ts`), and `api` implements this interface. Phase 2 adds a `FirebaseApi` that implements the same interface.

```ts
export type Role = 'ELECTRICIAN' | 'DEALER' | 'DISTRIBUTOR';
export interface PantanApi {
  // session & auth
  getSession(): Promise<Session | null>;
  login(p: { role: Role; identifier: string; password: string }): Promise<Session>;   // errors: INVALID_CREDENTIALS, ROLE_MISMATCH, PENDING_APPROVAL
  logout(): Promise<void>;
  requestPasswordReset(email: string): Promise<void>;
  sendSignupOtp(mobile: string): Promise<{ resendInSec: number }>;
  verifySignupOtp(mobile: string, code: string): Promise<{ verificationToken: string }>; // WRONG_CODE
  isUsernameAvailable(username: string): Promise<boolean>;
  registerElectrician(p: RegisterElectrician): Promise<Session>;
  lookupDistributor(distributorId: string): Promise<PartnerSummary>;                   // NOT_FOUND, NOT_ACTIVE
  registerDealer(p: RegisterDealer): Promise<Session>;
  registerDistributor(p: RegisterDistributor): Promise<{ applicationId: string }>;
  getApplicationStatus(applicationId: string): Promise<{ status: 'PENDING'|'APPROVED'|'REJECTED'; distributorId?: string; issuedAt?: string }>;
  // profile & prefs
  getMe(): Promise<UserProfile>;
  updateProfile(p: Partial<UserProfileEditable>): Promise<UserProfile>;
  // wallet & ledger
  getWallet(): Promise<Wallet>;                          // { available, onHold, frozen, inClaims, todayEarned }
  getLedger(q: { filter: 'ALL'|'EARNED'|'REDEEMED'; cursor?: string }): Promise<Page<LedgerItem>>;
  // product scan (electrician)
  verifyProductCode(codeOrPayload: string): Promise<ProductScanPreview>; // ALREADY_USED{usedAt,byYou}, NOT_ELIGIBLE, INVALID, WRONG_ROLE
  claimProductPoints(qrId: string): Promise<{ credited: number; wallet: Wallet; ledgerItem: LedgerItem }>;
  // redemption — redeemer side
  resolvePartnerQr(payload: string, expect: 'DEALER'|'DISTRIBUTOR'): Promise<PartnerSummary>; // INVALID, PAUSED, NOT_LINKED
  createRedemption(p: { partnerId: string; points: number }): Promise<Redemption>; // BELOW_MIN, INSUFFICIENT, ACTIVE_EXISTS
  getRedemption(id: string): Promise<Redemption>;
  getActiveRedemption(): Promise<Redemption | null>;
  confirmCashReceived(id: string): Promise<Redemption>;
  cancelRedemption(id: string): Promise<Redemption>;
  // redemption — receiver side (dealer/distributor)
  listIncomingRedemptions(): Promise<IncomingGroups>;  // { inProgress, today, earlier }
  reportCashGiven(id: string): Promise<Redemption>;     // WINDOW_CLOSED
  getMyQr(): Promise<{ payload: string; takingRedemptions: boolean; todayCount: number; todayAmount: number }>;
  setTakingRedemptions(on: boolean): Promise<void>;
  getDistributorCard(): Promise<DistributorCard>;
  // claims (distributor)
  createClaim(p: { points: number; invoice?: LocalFile }): Promise<Claim>;
  listClaims(): Promise<Claim[]>;
  // content
  getHomeBanners(): Promise<Banner[]>;
  getOffers(): Promise<OffersFeed>;                     // { hero, offers[], newProducts[], updates[] }
  getOffer(id: string): Promise<OfferDetail>;
  getCategories(): Promise<CategoryPdf[]>;              // incl. keywords, pages, sizeMb, updatedAt, pdfAsset
  getDocument(id: string): Promise<PdfDocument>;        // title, pages, size, updatedAt, cover, features, rows, assetUri
  getBrochures(): Promise<Brochure[]>;
  getDownloads(): Promise<DownloadDoc[]>;
  getProduct(id: string): Promise<Product>;
  getNotifications(): Promise<NotificationItem[]>;
  markAllNotificationsRead(): Promise<void>;
  getFaqs(): Promise<Faq[]>;
  getContent(key: 'about'|'privacy'|'terms'|'social'|'support'): Promise<ContentBlock>;
  submitIssue(p: { category: string; text: string; photo?: LocalFile; refId?: string }): Promise<{ ticketId: string }>;
}
```

- Errors are thrown as `ApiError { code: string; message: string; meta?: object }`. Screens map the codes to the exact copy.
- All types are serialisable JSON with ISO timestamps, so Firestore documents map 1 : 1.

### 11.2 Data model (Firestore-ready; collection names fixed now)

| Collection | Key fields |
|---|---|
| `users/{uid}` | role, status (`ACTIVE` / `PENDING_APPROVAL` / `BLOCKED`), name, businessName, ownerName, username, email, mobile, mobileVerified, publicId (PAN-/DL-/DS-), city, state, pincode, address, gstin, serviceAreas[], language, photoUrl, linkedDistributorUid (dealer), takingRedemptions (dealer/distributor), bankLast4 (distributor), createdAt |
| `wallets/{uid}` | available, onHold, frozen, inClaims, lifetimeEarned, updatedAt |
| `ledger/{id}` | uid, type (`SCAN_CREDIT`, `BONUS`, `REDEEM_DEBIT`, `REDEEM_CREDIT`, `RETURN`, `CLAIM_DEBIT`, `CLAIM_RETURN`), points (±), title, subtitle, refType, refId, status, createdAt |
| `skus/{skuId}` | name, category, variant, points, mrp, active |
| `qrCodes/{qrId}` | skuId, code (e.g. PAN-MS16-0421), status (`UNUSED` / `USED` / `VOID`), usedBy, usedAt, batchId |
| `redemptions/{id}` | kind (`E2D` / `D2S`), redeemerUid, receiverUid, points, state (Section 10.2), createdAt, completedAt, cancelledAt, returnAt, reportedAt, resolvedAt, resolution |
| `claims/{id}` | distributorUid, points, invoiceUrl, status, createdAt, reviewedAt, paidAt, paymentRef |
| `distributorApplications/{id}` | uid, status, submittedAt, reviewedBy, distributorId |
| `offers/{id}` | type (`MULTIPLIER` / `CAMPAIGN` / `ANNOUNCEMENT` / `NEW_PRODUCT`), title, subtitle, eyebrow, coinBig, coinSmall, startsAt, endsAt, rules, eligibleCategories[], multiplier, goal, bonus, cta {label, target} |
| `banners/{id}` | order, offerId or target, pill, rightPill, schedule |
| `categories/{id}` / `documents/{id}` | name, keywords[], icon, pdfPath, pages, sizeMb, updatedAt, features[], rangeRows[] |
| `notifications/{uid}/items/{id}` | type, title, body, deepLink {screen, params}, read, createdAt |
| `content/{key}` | about, privacy, terms, faqs[], social links, support phone and hours |
| `settings/app` | pointValueInr=1, minRedeemElectrician=100, cancelReturnHours=24, autoCompleteHours=2, reportWindowHours=24 |
| `tickets/{id}` | uid, category, text, photoUrl, refId, status |

### 11.3 Mock implementation (`src/api/mock`)

- **`db.ts`:** an in-memory store shaped like the collections above. It loads from AsyncStorage key `pantan.mockdb.v1`, or seeds from JSON on first run or on reset, and persists after every mutation.
- **`latency.ts`:** every call waits a random 300–800 ms. The Demo Panel has a "Slow network" toggle (1.5–3 s) and a "Fail next request" toggle, which throws `NETWORK` and shows the retry UI.
- **`clock.ts`:**
  - `now()` returns real time plus `demoOffsetMs`.
  - The Demo Panel's "+1 hour", "+24 hours" and "Reset clock" buttons change the offset.
  - On every API call, run `processTimers()`: HELD past autoCompleteHours becomes COMPLETED, and CANCELLED_RETURNING past cancelReturnHours (not reported) becomes RETURNED. Generate the notifications for each.
- **Single shared database for all personas on the device.** An electrician redeeming at ABC Electricals creates a redemption that **dealer ABC Electricals immediately sees** after switching persona. This is the key pitch moment, so make it work.
- **Seed timestamps are relative to first launch** (for example "today 4:20 PM", "yesterday", "−5 days"), so "Today" labels are always true. Absolute dates in offers and PDFs ("Updated 18 Sep 2026") stay as given.

### 11.4 Seed data (`src/api/mock/seed/*.json`)

**Users**

All demo passwords are `demo1234`. In demo mode, accept any non-empty password for the seeded users.

| Username | Role | Details |
|---|---|---|
| `nabil` | Electrician | **Nabil**, PAN-10245, +91 98765 43210, Kolkata, WB 700001, English, balance **420**, today +0 |
| `abc.electricals` | Dealer | **ABC Electricals**, owner Amit Shaw, DL-2231, +91 98300 11223, Shop 12 Burrabazar Market, Kolkata; linked to PQR (DS-0417); takingRedemptions=true; balance **2,000**; today +1,500 |
| `pqr.distributors` | Distributor | **PQR Distributors**, Sanjay Bose, DS-0417 (issued 24 Sep 2026), +91 98310 44556, 2nd Floor Strand Road, Kolkata; areas Kolkata, Howrah, Hooghly; bank XXXX 4471; takingRedemptions=true; balance **8,500**; today +2,000 |
| `sen.lighting` | Dealer | Sen Lighting, DL-2187, linked to PQR, **takingRedemptions=false** (use it to demo "paused") |
| `kumar.electric` | Dealer | Kumar Electric House, DL-2154, linked to PQR |
| `new.distributor` | Distributor | **PENDING_APPROVAL** (AP-30944), to demo the waiting screen |
| Other electricians | Electrician | Sourav Paul PAN-10388, Mithun Kar PAN-10412, Arup Sen PAN-10455, Rahul Das PAN-10301, Imran Ali PAN-10277 |

**Electrician ledger (before the demo)**

| Points | Item | When |
|---|---|---|
| +40 | Pantan FR Wire 2.5 sq mm | 3 days ago |
| +100 | Pantan MCB 32 A | 6 days ago |
| +250 | Pantan Ceiling Fan 1200 mm | 12 days ago |
| −500 | Reward Redeemed · ₹500 cash · Sen Lighting | 35 days ago |
| +120 | Pantan 6 A Socket × 4 | 41 days ago |
| … | earlier items | |

The seeded balance stays 420. After the demo scan (+100) it becomes **520**, and after redeeming 500 it becomes **20**. These are exactly the HTML numbers.

**Dealer incoming redemptions**

| Electrician | Amount | State | When |
|---|---|---|---|
| Mithun Kar | ₹500 | HELD | today 4:20 PM, RD-20930 |
| Sourav Paul | ₹1,000 | COMPLETED | today 1:05 PM |
| Arup Sen | ₹1,000 | CANCELLED_RETURNING | today 11:15 AM, RD-20918, return in ~23:41 |
| Imran Ali | ₹500 | COMPLETED | today 10:30 AM |
| Rahul Das | ₹500 | COMPLETED | earlier |

The dealer's ledger also has "Redeemed with PQR Distributors · −2,000 · ST-5480" from 9 days ago.

**Distributor incoming redemptions**

| Dealer | Amount | State | When |
|---|---|---|---|
| ABC Electricals | ₹2,000 | HELD | today 5:10 PM, ST-5521 |
| Sen Lighting | ₹1,500 | CANCELLED_RETURNING | yesterday, ST-5517 |
| Kumar Electric House | ₹2,500 | COMPLETED | 22 Sep / 2 days ago |

**Distributor claims:** CL-0912 for 10,000, PAID, 10 Sep, "Paid to bank". The new claim CL-0937 is created by the demo.

**Why Mithun Kar and not Nabil:** the HTML shows *Nabil ₹500* as the dealer's in-progress item. In the app, the seed uses **Mithun Kar**, so electrician Nabil starts with no active redemption (only one HELD redemption per redeemer is allowed). When the electrician demo creates Nabil's ₹500 redemption at ABC (acceptance test 14), the dealer screens show exactly the HTML state: "Nabil · give ₹500 cash at the counter", with the generated `RD-` ID. All names, amounts and IDs on the dealer and distributor screens come from data. The layouts stay exactly like the HTML.

**Product QR codes**

| Code | SKU | Points / state |
|---|---|---|
| PAN-MS16-0421 | Pantan Modular Switch 16 A · 1-Way · White | 100, MRP ₹1,000, **UNUSED** |
| PAN-MC32-0187 | Pantan MCB 32 A | 100, **USED** by Nabil 6 days ago (ScanError demo) |
| PAN-FR25-1102 | Pantan FR Wire 2.5 sq mm | 40, UNUSED |
| PAN-CF12-0033 | Pantan Ceiling Fan 1200 mm | 250, UNUSED |
| PAN-SK06-0450 | Pantan 6 A Socket | 30, UNUSED |
| PAN-XX99-0001 | | NOT_ELIGIBLE |

Generate at least 30 more unused codes for repeated demos.

**Other seeds:**

- Banners, offers, updates and PDFs: exactly as in Sections 8 and 9.
- FAQs: the 9 items. Downloads: the 5 docs. Brochures: the 5 items.
- Social links: placeholders.
- Notifications per role: exactly the HTML items (electrician, dealer, distributor).

### 11.5 QR payloads (`src/utils/qr.ts`)

| Type | Payload | Example |
|---|---|---|
| Product | `PANTAN:P:<code>` | `PANTAN:P:PAN-MS16-0421` |
| Dealer | `PANTAN:D:<dealerId>` | `PANTAN:D:DL-2231` |
| Distributor | `PANTAN:S:<distributorId>` | `PANTAN:S:DS-0417` |

Manual entry accepts the bare code or ID. Anything else returns `INVALID`.

**Notifications generated by actions:**

| Action | Who | Title |
|---|---|---|
| Scan | Electrician | "Points Added" |
| Redemption created | Receiver | "Redemption Started" |
| Redemption completed | Redeemer | "Reward Redeemed" |
| Redemption completed | Receiver | "Points Received" |
| Cancelled | Both | "Redemption Cancelled" |
| Reported | Redeemer | "Redemption Under Review" |
| Returned | Redeemer | "Points Returned" |
| Claim submitted | Distributor | "Claim Under Review" |
| Claim paid (demo panel) | Distributor | "Claim Paid" |
| Distributor approved | Distributor | "You're approved" |

Each one has a deep link.

---

## 12. Presenter / Demo Panel (needed for a one-phone pitch)

The panel opens by **long-pressing the logo in the AppBar for 1.5 s**, or by **tapping "Pantan Rewards · Version 1.0" five times** on any Profile. It's enabled only when `EXPO_PUBLIC_DEMO_MODE=true`, which is the default for the Phase 1 APK.

It's a bottom sheet with these groups:

- **Persona:** switch instantly to Electrician (Nabil), Dealer (ABC Electricals) or Distributor (PQR). This logs in as that user and resets to their Home.
- **Simulate other party:**
  - "Electrician confirms cash" (completes the newest incoming HELD for the current dealer or distributor).
  - "Electrician cancels" (moves the newest incoming HELD to CANCELLED_RETURNING).
  - "Dealer reports cash given" (on my latest cancelled redemption).
  - "Admin resolves dispute → receiver / → redeemer".
  - "Admin approves distributor application".
  - "Admin pays latest claim".
  - "Admin rejects latest claim".
- **Time:** +1 hour, +24 hours, Reset clock (triggers auto-complete and returns).
- **Scanner helpers:**
  - "Next scan returns: valid / already used / not eligible / paused dealer / wrong distributor".
  - "Show demo QR codes": a screen with large rendered QRs for products, ABC, Sen Lighting and PQR, to scan from a second phone.
- **Network:** Slow network, Fail next request.
- **Data:** Reset all demo data (confirm first), and Export mock DB JSON (share sheet).

All prototype-only hints in the HTML (for example the dashed "PROTOTYPE · try a paused dealer" pill and "simulate reply" boxes) must **not** appear in the app UI. They live in this panel.

---

## 13. Config, placeholders and known HTML snapshot differences

`src/config/app.ts` holds these, so the client can change them in one file. Placeholders are flagged so they can be confirmed with the client.

| Key | Demo value | Note |
|---|---|---|
| `AUTO_COMPLETE_HOURS` | 2 | Shown as "[X] hours" in the HTML. **Confirm with client** |
| `CANCEL_RETURN_HOURS` / `REPORT_WINDOW_HOURS` | 24 / 24 | |
| `MIN_REDEEM_ELECTRICIAN` | 100 | Dealer and distributor have no minimum |
| `REVIEW_TIME_TEXT` | "1–2 working days" | Shown as "[REVIEW TIME]" in the HTML |
| `SUPPORT_PHONE` / `SUPPORT_HOURS` | "1800-XXX-XXXX" / "9 AM – 7 PM" | Shown as [SUPPORT HOURS] in the HTML |
| `SOCIAL_LINKS` | placeholders | Shown as [ADD OFFICIAL SOCIAL LINKS] in the HTML |
| `ABOUT_COMPANY_TEXT`, `PRIVACY`, `TERMS`, `LAST_UPDATED`, `OFFER_TERMS` | sample text from the HTML | Hide the "Sample text" banners only when real text is supplied |
| `ANDROID_PACKAGE` | `com.pantan.rewards` | Confirm with client |
| `FONT_FAMILY` | Plus Jakarta Sans | Alternatives: Manrope / DM Sans / Inter |

**Static HTML values that must be data-driven in the app:**

1. The Home points card shows **420** and Rewards shows **520**. Both are the same live balance (420 before the demo scan, 520 after).
2. The Offers top-bar "420 pts" is the logged-in user's live balance, for every role.
3. "Today: 3 redemptions · ₹2,000", "This week: 3 redemptions · ₹6,000", countdowns, "4/10 scans", "+100 points added today", the to-do card and the alert banners are all computed.
4. Names, IDs and amounts in result screens come from the actual redemption, claim or scan.
5. Prototype-only screens: `HomeCampaign` and `PointsCard` are not routes.
6. `CategoryProducts`, `ProductDetail`, `Brochures` and `BrochureViewer` are secondary screens. Wire them as described in Section 9.6 so none is orphaned.
7. Mock PDF pages are native views in Phase 1. **Phase 2** switches the viewer to real PDFs from Firebase Storage using `react-native-pdf` (dev build), keeping the same header, meta strip, search UI and bottom bar. Search then uses the PDF text layer (or server-extracted text).

---

## 14. Phase 2 preview: Firebase plus the Admin Portal (for context only; do NOT build now)

### 14.1 Firebase backend (Phase 2)

- **Auth:** Firebase Auth email/password.
  - Username login uses a callable `resolveLogin(identifier, role)` that maps username to email and checks the role.
  - Sign-up mobile verification uses Firebase Phone Auth **only at sign-up**, or an SMS provider (MSG91). The decision is pending.
  - Login is never OTP-based.
- **Firestore:** the collections in Section 11.2. **Clients never write balances.** Every point movement is a **Cloud Function** running in a Firestore transaction:
  - `claimProductPoints`, `createRedemption`, `confirmCashReceived`, `cancelRedemption`, `reportCashGiven`, `resolveDispute` (admin), `createClaim`, `reviewClaim` / `payClaim` (admin), `approveDistributor` (admin; generates DS-xxxx).
  - Scheduled jobs `processRedemptionTimers` (every 5–15 min) and `campaignBonuses`.
- **Security rules:** users read their own docs and the public content. Dealers and distributors read incoming redemptions only where they're the receiver. Admin uses custom claims.
- **Storage:** PDFs, invoices, profile photos, issue photos. **Cloud Messaging:** push for every notification type in Section 11.5.
- **App switch:** `EXPO_PUBLIC_API_MODE=firebase` makes `src/api/index.ts` return `FirebaseApi`, which implements the **same `PantanApi`**. **No screen changes are allowed in Phase 2**, so design Phase 1 accordingly.

### 14.2 Admin web portal (Phase 2/3: React + Vite + TypeScript + Firebase, hosted on Firebase Hosting)

Admin roles are Super Admin and Ops, controlled by custom claims. Every action is written to `auditLog`.

| Module | What it does |
|---|---|
| Dashboard | Points issued, redeemed and in claims; liabilities by role; pending approvals, claims and disputes; scans per day; top dealers |
| Distributor applications | Review KYC details (GSTIN, address, areas), **Approve, which auto-generates the Distributor ID**, or Reject with a reason. Notify the applicant |
| Users | Electricians, dealers and distributors: search and filter; view the profile, wallet, ledger and redemptions; block or unblock; change a dealer's linked distributor; reset password |
| Claims | Queue of distributor claims with the invoice preview. Approve, mark **Paid** (payment reference / UTR, date), or Reject with a reason. Points are deducted on Paid and returned on Reject |
| Disputes | Reported cancellations: both parties, timeline, notes and attachments. Resolve to the receiver or the redeemer, with a mandatory note |
| Fraud flags | Users over thresholds (for example 3 reported cancels in 30 days, or a burst of scans). Warn or block. Thresholds are in Settings |
| Products and QR codes | SKUs (category, variant, points, MRP, active). **Generate QR batches** (N codes per SKU), export a printable PDF or CSV, void codes, view scan logs |
| Catalogue and PDFs | Upload category PDFs and the main catalogue. Pages, size and **last updated** are filled in automatically. Manage the brochures and the Downloads list |
| Offers, schemes and banners | Create multiplier offers (category, multiplier, start and end) and campaigns (goal, bonus), announcements and new-product cards. Order the home banners, with live preview of the red banner card |
| Notifications | Broadcast by role, city or area. Push plus in-app |
| Content | About, Privacy, Terms, FAQs, support phone and hours, social links |
| Settings | Point value, minimum redeem (electrician), auto-complete hours, cancel-return hours, report window, fraud thresholds |
| Reports | Export CSV of ledgers, redemptions, claims and scans by date range |

---

## 15. Acceptance tests (run all of these on a real Android device before calling it done)

**Electrician (Nabil)**

1. Splash → Welcome (the carousel auto-plays) → Login (Electrician, nabil / demo1234) → Home shows **420**.
2. Scan `PAN-MS16-0421` (camera or manual) → Product Found → Add 100 Points → **Points Added: new balance 520** → Home shows 520 and "+100 points added today". A notification is added.
3. Scan `PAN-MC32-0187` → "QR code already used" with the date.
4. Rewards → Redeem → chip 500 → Scan Dealer's QR (`PANTAN:D:DL-2231`) → Confirm (Balance after 20) → Request ₹500 Cash → Collect your cash → **I Got the Cash** → ₹500 Redeemed, balance 20.
5. Repeat with Cancel → "Returning in 24 hrs". Demo Panel "Dealer reports" → Notification "Redemption Under Review" → RedeemDisputed.
6. Repeat with Cancel → Demo Panel **+24 hours** → points returned, balance restored, "Points Returned" notification.
7. Scan the Sen Lighting QR (paused) → RedeemPaused, points unchanged.
8. Validation: redeeming 50 gives the minimum error; redeeming more than the balance is blocked.
9. Products search "fan" → Fans → PDF viewer → search "1200" → 2 matches highlighted, next/prev works → Download → Share.
10. Offers filters, live countdown, progress bar; OfferDetail → Start Scanning.
11. Language → हिन्दी → the whole app switches → back to English.
12. Side menu: every item opens. Logout → Login.

**Dealer (ABC Electricals)**

13. Login as Dealer → Home: 2,000, to-do card "1 redemption in progress" → View → info screen with **no approve button**.
14. **Cross-persona check:** as Nabil, start a redemption at DL-2231. Switch to the dealer → it appears under IN PROGRESS and in the Home to-do card. Switch back, tap I Got the Cash. As the dealer, balance +500, "Points Received".
15. DealerQR → toggle **off** → the QR fades with "Paused". As the electrician, scanning ABC now gives RedeemPaused. Toggle back on.
16. Redemptions → Arup Sen (cancelled) → live countdown → I Gave Cash · Report → Reported.
17. Centre **Scan** → scan `PANTAN:S:DS-0417` → distributor verified → All (2,000) → Request → Collect → I Got the Cash → "₹2,000 Redeemed!", balance 0. Scanning `PANTAN:S:DS-0999` gives the not-linked error.

**Distributor (PQR)**

18. Login → Home: 8,500, to-do card, **Distributor ID card**: Copy ID shows a toast, Share opens the share sheet.
19. Centre **My QR** → toggle, alert, Redemptions → Sen Lighting cancelled → Report.
20. Rewards → Claim from Pantan → All → attach invoice → Submit → "Claim submitted CL-xxxx" → History shows Pending. Demo Panel "Admin pays claim" → Paid, plus a notification.

**Sign-up**

21. Electrician: Role → Details → OTP (any 6 digits; 000000 fails) → Work details → Account ready (new PAN-ID) → Home with balance 0.
22. Dealer: … → Distributor ID `DS-0417` shows the green "Found" card; `DS-9999` shows the not-found error → Create Account → You're all set (new DL-ID) → Show My QR.
23. Distributor: … → Submit for Verification → Waiting for approval → Check Status (still pending) → Demo Panel "Admin approves" → Check Status → You're approved (new DS-ID) → Go to Home.
24. Login as `new.distributor` → Waiting for approval screen.

**General**

25. Kill and reopen the app: the session and all data persist. Demo Panel "Reset" restores the seed.
26. No yellow-box warnings, no crashes. Android back behaves as in Section 7. Fonts are loaded. Status bar colours are correct on red and dark screens. Layout is correct on 360 dp and 412 dp wide phones (no clipping or horizontal scroll).

Also write **Jest tests** for `rules.ts`:

- minimums
- linked-distributor rule
- one-active-redemption rule
- every state-machine transition
- timers (auto-complete and return)
- claim reservation
- QR reuse

And write component tests for AmountPicker and PdfViewer search.

---

## 16. Build and deliver the APK

1. `app.config.ts`:
   - name "Pantan Rewards", slug `pantan-rewards`, version `1.0.0`, `android.package` from config, `android.versionCode` 1.
   - Adaptive icon: the white Pantan symbol on `#C8102E`.
   - Splash: red background with the white lockup.
   - `userInterfaceStyle: light`.
   - Permissions: CAMERA, plus media and storage for saving the QR.
2. `eas.json`:

   ```json
   {
     "cli": { "appVersionSource": "local" },
     "build": {
       "preview": {
         "android": { "buildType": "apk" },
         "env": { "EXPO_PUBLIC_API_MODE": "mock", "EXPO_PUBLIC_DEMO_MODE": "true" }
       },
       "production": {
         "android": { "buildType": "app-bundle" },
         "env": { "EXPO_PUBLIC_API_MODE": "firebase", "EXPO_PUBLIC_DEMO_MODE": "false" }
       }
     }
   }
   ```

3. **Cloud build:** `npm i -g eas-cli && eas login && eas build -p android --profile preview`, then download the `.apk`.
4. **Local build (no Expo account):** `npx expo prebuild -p android --clean && cd android && ./gradlew assembleRelease`. The APK is at `android/app/build/outputs/apk/release/app-release.apk`. JDK 17 and the Android SDK are needed; sign with the debug keystore for the demo build.
5. **README.md** covers:
   - install
   - `npx expo start`
   - running on a device
   - both APK build paths
   - env flags
   - Demo Panel usage
   - demo credentials and QR payloads
   - "How Phase 2 swaps in Firebase"

   Commit `docs/DEMO_SCRIPT.md`: a 7-minute pitch walkthrough using test flows 1, 2, 4, 13, 14, 15, 17, 18 and 20.

---

## 17. How to work (instructions for Claude Code)

1. Read this whole spec and open the HTML. Run `scripts/extract-design.mjs` and create `docs/SCREEN_CHECKLIST.md`, listing all the screen IDs from the HTML sidebar.
2. Scaffold the project (Section 5). Add the theme tokens, fonts and icons, and the illustration components from the extracted SVGs.
3. Build the layout components (AppBar, TopBar, TabBar with the raised centre button, SideMenu, ActionBar) and the UI kit. Verify them against the HTML screenshots.
4. Build `src/api` (types, then the mock DB, seed, rules, clock and latency) with Jest tests **before** the screens.
5. Build the screens in this order: auth/sign-up → electrician → dealer → distributor → shared content → PDF viewer → Demo Panel.
6. After each screen, compare it side by side with the HTML screenshot (spacing, sizes, colours, copy) and tick it off in the checklist.
7. Run the acceptance tests in Section 15. Fix everything.
8. Build the APK (Section 16) and report back with:
   - the APK path or EAS link
   - the completed checklist
   - any deviations from the HTML, with the reason for each
   - open questions for the client (Section 13 placeholders)

**Don't stop until every screen and flow is done.** If something is ambiguous: the visual answer is in the HTML; the behavioural answer is in Section 10. If it's still unclear, choose the option that keeps the Phase 2 Firebase swap easiest, and note it in the report.
