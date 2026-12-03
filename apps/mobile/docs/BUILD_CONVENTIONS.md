# Build conventions — Pantan Rewards Phase 1

Read this before building any screen. The client build spec is
`S:\pantan-app\PANTAN_REWARDS_BUILD_SPEC_1.md` ("BS"); the visual source of truth is
`S:\pantan-app\pantan-rewards-prototype_4.html`. When BS and the HTML disagree, **the HTML wins on
visuals and copy, BS wins on behaviour** (BS §1).

## 1. Where the design lives (already extracted — don't re-extract)

For screen `X` (the HTML template id, which is also the route name):

| File | Use it for |
|---|---|
| `docs/design-extract/html-lite/X.html` | **Layout and exact styles.** Every inline style (px, colours, radii, gaps, font sizes/weights). SVGs are collapsed to `<Icon name="…" size="WxH" color="…" sw="…"/>` or `<Illustration name="…"/>` stubs that map 1:1 to our components. |
| `docs/design-extract/X.txt` | Visible text, for copying strings **verbatim**. |
| `docs/design-extract/js/X.js` | The screen's dynamic bits: mock lists, filter logic, conditional styles (e.g. selected vs unselected chip styles). |
| `docs/design-extract/png/X.png`, `X-end.png` | 390×844 screenshots (top, and scrolled to the bottom) for visual QA. Look at them. |

Templates use `{{holes}}`, `<sc-if value="{{flag}}">` (conditional) and `<sc-for list="{{items}}">`
(loop). `href="Y.dc.html"` means "navigate to route Y".

**Fidelity rules (BS §1.3):** design width 390, map px → dp **1:1**; copy paddings, gaps, radii,
borders, font sizes/weights and colours exactly; copy text exactly (including Hinglish); use the
**same icons** (our `Icon` set is generated from the HTML); 44 dp minimum touch targets.
CSS → RN notes: `gap` works; `box-shadow` → `boxShadow` style string (RN 0.88 supports it,
copy the HTML value); `letter-spacing: .1em` → `<Txt ls={0.1}>`; `line-height: 1.4` →
`<Txt lh={1.4}>`; `linear-gradient` → `expo-linear-gradient`; `radial-gradient` →
`react-native-svg` `RadialGradient` in an absolutely positioned `Svg`; `dashed` borders work.

## 2. Project layout (only the parts you touch)

```
src/
  api/            types.ts (THE contract), index.ts (`api`, `now`, `demo`). Never import api/mock.
  app/navigation/ routes.ts (route names + params), nav.ts (go, replace, goHome, goBack, openLink, roleRoute)
  components/
    icons/        <Icon name size color strokeWidth/>  (names: see src/components/icons/glyphs.ts)
    illustrations/<Illustration name width/>, <PantanLockup height color/>, <PantanSymbol/>, <ProductIcon kind size/>
    layout/       <Screen>, <ActionBar>, <AppBar/>, <TopBar/>, <TopBarButton/>, TabBar, SideMenu
    ui/           Txt, Button, Card, Row/Rows, SectionHeader, Hero, B, BigAmountCard, VerifiedBanner,
                  StatusStrip, PartyCard, InfoBox, Timeline, Field, PasswordField, MobilePrefix,
                  SelectField, Checkbox, RadioCard, SegmentedControl, OtpInput, AmountPicker, Toggle,
                  FilterPills, SearchBar, HistoryRow, MonthHeader, PersonRow, Accordion, ProgressBar,
                  Sheet, ConfirmSheet, Skeleton, SkeletonList, ErrorCard, QueryView, EmptyState, StatusChip
    domain/       Feature components shared between screens (owned per area, see §8)
  config/app.ts   Business constants + client placeholders. Never hardcode 100, 2 hours, 24 h, support phone…
  hooks/api.ts    TanStack Query hooks + useApiMutation. Screens call ONLY these.
  i18n/           locales/en/<namespace>.json
  screens/<area>/ Your screens + index.ts exporting `screens = { RouteName: Component }`
  store/          session (useSession, useRole), prefs (language, downloads), ui (menu, toast, demo)
  theme/          colors, font/fontFamily, radii, spacing, shadows
  utils/          format.ts (inr, groupIN, signedPoints, relativeDateTime, endsIn, hoursMinutesLeft,
                  countdownParts, formatMobile, initials, firstName…), qr.ts (buildQr, parseQr), ids.ts
```

Read the source of the components you use — they're small and documented. Prefer the shared
components; if one is close but not exact for your screen, pass a `style` or build a local
variant in your area rather than editing the shared one (other agents depend on it). If a shared
component is genuinely wrong versus the HTML, note it in your report.

## 3. Screens

```tsx
export function RedeemDone({ route }: ScreenProps<'RedeemDone'>) { … }
```
- Type props with `NativeStackScreenProps<AppParamList, 'X'>` (`AppParamList` from
  `@/app/navigation/routes`). Read params from `route.params`.
- Wrap in `<Screen header={…} footer={<ActionBar>…</ActionBar>}>`. Role home screens:
  `header={<AppBar/>}`, `inTabs`, and pull-to-refresh (`refreshing`/`onRefresh`). Inner screens:
  `header={<TopBar title="…"/>}`. Scanner/PDF screens: `<TopBar variant="dark"/>`, `topColor={colors.cameraDark}`.
  Screens inside a tab stack (see `TAB_ROUTES` in routes.ts) pass `inTabs`.
- **Success screens** (Done, Cancelled, Reported, ClaimDone, SignupDone…): Back goes to the role's
  Home, not into the flow — pass `onBack={() => goHome()}` to TopBar (if it has one) and handle the
  Android back button: `useFocusEffect` + `BackHandler` returning true after `goHome()`.
- Loading: every API-backed screen shows a **skeleton matching its layout** (compose `<Skeleton>`),
  errors show `<ErrorCard onRetry/>` (or use `<QueryView q skeleton>{data => …}</QueryView>`).
  Mutation buttons: `<Button loading={m.isPending}/>`.
- Toasts: `toast('…')` from `@/store/ui`.
- Haptics on successful scan and confirmations: `expo-haptics` (`Button haptic`).

## 4. Navigation

- Go to any route: `go('RedeemWaiting', { id })` — it knows whether the route is a root screen or
  inside a tab stack. `replace(...)` for flow steps Back shouldn't return to. `goHome()` resets to
  the role's Home (optionally `goHome('History')` to land on a screen on top of Home).
  `openLink(deepLink)` for API `DeepLink`s (notifications, banners). `goBack()` / `useNavigation()` for back.
- Role-specific targets: `roleRoute('rewards' | 'history' | 'profile' | 'home' | 'center')` returns
  the current role's route (e.g. 'DealerRewards'). Shared screens must use this — "Rewards" for a
  dealer is DealerRewards (BS §7).
- Route names and params are in `src/app/navigation/routes.ts`. If you need a param that isn't
  there, add it there (it's shared — keep edits minimal and mention them in your report).
- Don't touch `RootNavigator.tsx` / `RoleTabs.tsx`; registration is automatic from your area's
  `index.ts`.

## 5. Data

- Hooks in `src/hooks/api.ts` (`useWallet`, `useMe`, `useLedger`, `useRecentLedger`, `useActiveRedemption`,
  `useRedemption(id, {poll})`, `useIncomingRedemptions`, `useMyQr`, `useDistributorCard`, `useClaims`,
  `useHomeBanners`, `useOffers`, `useOffer`, `useCategories`, `useDocument`, `useBrochures`,
  `useDownloads`, `useProduct`, `useProducts`, `useNotifications`, `useUnreadCount`, `useFaqs`,
  `useContent`). Add a hook there if you need a read that's missing (append only).
- Mutations: `const m = useApiMutation((v: X) => api.createRedemption(v), { onSuccess: (r) => replace('RedeemWaiting', { id: r.id }) })`.
  It invalidates every query on success (one shared mock DB for all personas).
- Errors are `ApiError` with a `code` (see `ApiErrorCode` in types.ts) and `meta`. Map codes to the
  exact HTML/BS copy in your screen.
- Time: use `now()` from `@/api` (the demo clock), never `Date.now()`/`new Date()`, for "Today"
  labels and countdowns. Re-render countdowns with a 30–60 s interval.
- Never compute balances or business rules in a screen — the API returns them. UI-only
  validation (e.g. "at least MIN_REDEEM_ELECTRICIAN") is fine for live feedback; the API is the
  authority.
- `api` methods may be called directly only inside `useApiMutation` / query hooks.

## 6. Text and i18n

- All user-visible text goes through i18next: `const { t } = useTranslation('<your namespace>')`.
  Put English strings in `src/i18n/locales/en/<your namespace>.json`, copied **verbatim** from the
  HTML. Interpolate values: `"request": "Request {{amount}} Cash"` with `amount: inr(500)`.
  Use `common` keys (`src/i18n/locales/en/common.json`) for tabs, status chips, generic actions —
  read it, don't edit it (add to your own namespace instead).
- Use `<Txt s w c lh ls>` for all text (fonts per weight; Android ignores fontWeight).
- Numbers: `groupIN`, `inr`, `signedPoints` from utils/format (en-IN grouping, U+2212 minus).
- Prototype-only hints (dashed "PROTOTYPE · try…" pills, "simulate reply" boxes) must NOT appear —
  the Demo Panel covers them (BS §12).
- The HTML's static snapshot values must be data-driven (BS §13): balances, names, IDs, counts,
  countdowns, "+100 points added today", etc. come from the API.

## 7. Checks before you finish

1. `npx tsc --noEmit` — no errors in your files. Other agents work in parallel: errors in files you
   don't own may appear; ignore them, but never leave errors in yours.
2. `npx expo lint` — clean for your files.
3. Every route in your area is exported from `src/screens/<area>/index.ts`.
4. Compare each screen against `docs/design-extract/png/X.png` (and `X-end.png`) by reading the
   HTML styles again; fix differences.
5. Your final report: routes built; shared files you edited (routes.ts params, hooks/api.ts
   additions) and why; deviations from the HTML/BS with reasons; anything you couldn't do.

## 8. Ownership (parallel build — stay in your lane)

| Area (namespace) | Owns |
|---|---|
| auth, signup | `src/screens/auth/**`, `src/screens/signup/**`, en/auth.json, en/signup.json |
| home | `src/screens/home/**`, `src/components/domain/home/**`, `src/components/layout/SideMenu.tsx`, en/home.json |
| redeem | `src/screens/redeem/**`, `src/components/domain/redeem/**` (incl. the shared camera `Scanner`), en/redeem.json |
| receiver | `src/screens/receiver/**`, `src/components/domain/receiver/**`, en/receiver.json |
| content, profile | `src/screens/content/**`, `src/screens/profile/**`, `src/components/domain/content/**`, `assets/pdfs/**`, en/content.json, en/profile.json |
| demo | `src/screens/demo/**`, en/demo.json |

Shared, append-only edits allowed: `src/app/navigation/routes.ts` (params), `src/hooks/api.ts`
(new hooks). Everything else outside your lane is read-only. Cross-area components you depend on
are listed in your brief with their props — code against those props even if the file doesn't
exist yet.
