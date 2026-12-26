# /spec — source of truth

Everything in this folder is hand-edited and reviewed. Everything outside it is either
generated from here or verified against it.

The BRD PDF is **not** the source of truth. It is the historical proposal document. Its
extracted text lives in `/spec/source/` so that any spec line can be traced back to a BRD
page number, but where the spec and the PDF disagree, **the spec wins** and the PDF is stale.

## Why

The BRD is a good document and a bad spec. It is unversioned, unmergeable, unlintable, and it
carries roughly 30 "to be finalized" markers that are invisible to any tool. The prototype
HTML has already diverged from it — the prototype makes Scan and Rewards primary tabs while
BRD p.11 explicitly keeps Rewards out of navigation. That drift happened because nothing
mechanically compared the two. This folder is the fix.

## Layout

| Path | Holds | Status |
|---|---|---|
| `decisions/` | ADRs — one file per decision, numbered, immutable once accepted | hand-edited |
| `api/openapi.yaml` | The contract between mobile, admin, and backend — published/versioned for the admin side per ADR-0007 | hand-edited |
| `domain/*.schema.json` | Entity definitions (product, brochure, promotion, user, reward account, claim, reimbursement, redemption, qr_code) | hand-edited |
| `rules/reward-rules.yaml` | The 20 rules from BRD R12, declaratively | hand-edited |
| `ui/tokens.json` | Design tokens, compiled to RN styles and CSS | hand-edited |
| `ui/screens.yaml` | Screen inventory and IA for the mobile app only (Electrician/Dealer/Distributor) — no admin screens, see ADR-0007 | hand-edited |
| `admin-panel-scope.md` | What the separately-built admin panel controls, at the capability/API level — the handoff brief, not a UI spec | hand-edited |
| `source/` | Extracted BRD text, for traceability only | generated, do not edit |

## Conventions

**Decision records.** New ADR numbers are never reused. Accepted ADRs are not edited — they
are superseded by a new ADR that references them. Every ADR carries Status, Date, Source, and
an explicit Consequences section listing accepted costs, not just benefits.

**Unsettled things get decisions, not specifications.** Where the BRD says "to be finalized",
write a thin ADR with options and a blocked-on marker. Do not write a full spec for behaviour
nobody has agreed to — you would be building precise documentation for a module that may not
be approved. This is why the still-open rows in `rules/reward-rules.yaml` carry a status and
a note, not an invented value. (The rewards programme itself was exactly this kind of
unsettled thing until the client confirmed its mechanism directly — see ADR-0004, which is why
that ADR exists at all rather than a rules-file entry alone.)

**Traceability.** Every spec artefact cites its BRD page. If a spec statement has no BRD
basis, it is a new decision and needs an ADR.

## The working loop

Per the agreed workflow — **spec → review → implement**:

1. I write or change spec files
2. You review them as a client would: is this what Pantan agreed to?
3. Only then do I implement, and verify the implementation against the spec
4. CI gates (ADR-0003) prove the implementation still matches

Step 2 is not a formality. The whole mechanism depends on you rejecting what is wrong at
step 2, because nothing downstream will catch it for you.

## Current state

**Read ADR-0008 first.** On 2026-11-02 the client delivered a full build spec
(`PANTAN_REWARDS_BUILD_SPEC_1.md`) and a 90-screen final prototype
(`pantan-rewards-prototype_4.html`), both in the repo root. ADR-0008 makes them the source of
truth for Phase 1 and records what they supersede. In short: points are credited instantly on
scan (no dealer approval), electricians self-register and redeem at any dealer from 100 points,
and every redemption uses hold-and-confirm instead of approvals.

- ADR-0001 platform stack — accepted. Still Expo + React Native.
- ADR-0002 admin system greenfield — accepted, blocked on Q1 (legacy data migration?). Q2
  resolved by ADR-0007.
- ADR-0003 monorepo and pipeline — accepted. The tokens → style-dictionary pipeline is deferred;
  Phase 1 tokens live in `apps/mobile/src/theme` (build spec §6).
- ADR-0004 rewards in v1 — accepted, **partly superseded by ADR-0008**. Still true: rewards are
  in scope, cash flows upward, and Pantan is the only actor never reimbursed. Superseded: dealer
  approval of earning, dealer-initiated registration, the 500-point minimum, and the four-event
  reimbursement mechanics.
- ADR-0005 Firebase backend — accepted for **Phase 2**. §3 (phone/OTP sign-in) is superseded by
  ADR-0008: login is username/email + password, OTP only at sign-up. Phase 1 has no Firebase.
- ADR-0006 QR code service isolation — accepted, still in force. In Phase 1 the mock's QR
  service is the one module; `verifyProductCode` and `claimProductPoints` are its only callers.
- ADR-0007 admin panel is a separate project — accepted. Build spec §14.2 describes its modules
  for Phase 2.
- ADR-0008 instant credit, hold-and-confirm, and the Phase 1 build spec — accepted.
- ADR-0009 Supabase backend — accepted 2026-11-28. It replaces ADR-0005 (Firebase) with
  Supabase's free plan, makes sign-up verify email now with mobile OTP later, and puts a usage
  limit on every request (§12). The backend lives in `supabase/`. Deployed on 2026-11-29 to
  the live project in Mumbai. Email sign-up won't work until custom SMTP is connected (see
  `supabase/README.md`, "Going live").
- ADR-0010 real product catalogue — accepted 2026-11-28. Pantan's sheet replaces the demo
  catalogue: 10 groups, series, and 247 products by model number. Pantan sets points from
  the admin portal. Product QR codes become signed: `PAN-XXXX-XXXX-XXXX` (the fixed `PAN-` is
  superseded by ADR-0026: the admin can change the prefix for new batches). On 2026-11-29 the
  owner confirmed Pantan sells no wires, fans or RCCBs. The sheet's "MCB & RCCB" group is
  therefore shown as "MCBs", and the prototype's Wires and Fans screens stay removed.
- ADR-0011 basic admin panel — accepted 2026-11-29. A basic admin web app in
  `apps/admin-panel` (applications, claims, disputes, users, points, QR batches, activity log),
  superseding ADR-0007's "not built here" for that basic scope.
- **Admin panel hosting (owner, 2026-12-03):** this settles ADR-0011's hosting follow-up. The
  panel is hosted on Cloudflare Pages' free plan, in the Cloudflare Pages project
  `pantan-admin`:
  - free, needs no card, and allows commercial use
  - built on this PC and uploaded with Wrangler, because the repo isn't on GitHub yet
  - not on Vercel Hobby, which is non-commercial only, or Netlify Free, where production
    deploys use up a monthly credit allowance

  Steps are in `apps/admin-panel/README.md`, "Deploy". Who at Pantan gets admin accounts is
  still open.

  It went live on 2026-12-03 at https://pantan-admin.pages.dev. The same day, migrations
  `20261201000013` to `20261201000017` (ADR-0012 and ADR-0013) were pushed to the live
  database, which the panel's newer pages need. Before a panel deploy, run
  `supabase db push --remote --dry-run` to confirm the live database isn't behind.
- **Home banners (owner, 2026-11-29):** the live app always shows the demo's three banners,
  bundled in the app (`apps/mobile/src/api/supabase/bundledBanners.ts`). That covers the Home
  carousel, the Offers hero and the two offer pages they open, whenever the database has no
  banners. They're display only: the backend doesn't run the Double Points or +50 Bonus
  schemes, so scans credit normal points. Making banners admin-editable and stored in the
  database comes later, with the admin panel's offers module.
- **Products section (owner, 2026-12-01):**
  - **Products tab:** no category search; colourful tiles.
  - **Inside a category:** search by name, model number or series, plus series chips.
  - **Pictures:** drawn per product, from the product's group, name and series
    (`apps/mobile/src/components/illustrations/ProductArt.tsx`) until there are real photos. Since
    ADR-0026 a picture uploaded in the admin panel replaces the drawing for that product.

  This overrides build spec §9.6's Products-tab search bar. `ui/screens.yaml` still describes
  the old search.
- **Rollout note on ADR-0012 §4 and ADR-0013 §4 (2026-12-03):** the
  `electrician_dealer_approval` switch is deployed **off**, unlike ADR-0012's "every flag
  starts on".
  - **Why:** the app already on phones can't send a dealer, so turning approval on before the
    new app ships would block every electrician sign-up.
  - **Plan:** the admin switches it on as soon as the new app is installed. From then on,
    dealer approval is mandatory, as the owner requires; the switch stays in the panel.
- ADR-0026 cartons, the code prefix and product pictures — accepted 2026-12-25: a product's "units
  per carton" (default 1, as before) makes a batch of N electrician codes come with ⌈N ÷ units⌉
  dealer carton codes (200 at 20 a carton → 10); the admin can change the code prefix (`PAN` →
  e.g. `PTN`) for new batches, each batch keeps its own and printed codes keep working; the panel's
  Catalogue & points page shows QR counts per product and takes an optional square picture per
  product (200–400 px, ≤ 60 KB, in the `products` bucket), which the app shows instead of the drawn
  graphic. It supersedes ADR-0013 §1's one box code per box and ADR-0010 §3's fixed `PAN-`
  prefix. Built 2026-12-25 (migration `20261225000034`, `supabase/CONTRACT-0026.md`), live
  since then (checked on 2026-12-27)
- ADR-0025 Pantan approves each new dealer — accepted 2026-12-25: a new dealer still names his one
  distributor at sign-up, but the request waits for the admin panel's new **Dealer requests** page
  (with a badge and the alarm), not for the distributor. On approval the dealer is told, and the
  distributor gets a "New Dealer Linked" notification. The distributor's app loses "New dealers"
  and Approve / Reject; "My Dealers" becomes a read-only list of his linked dealers. Requests
  already waiting move to the admin's queue. This supersedes ADR-0014 §2 on who decides. Built
  2026-12-25 (migration `20261225000033`), live since then (checked on 2026-12-27)
- ADR-0024 My Rewards and Gifts redesign — accepted 2026-12-25: a one-row balance card (coin,
  number counting up, "= ₹X"); under it, for electricians and dealers, "Avail Gifts": a bigger gift
  card with the next gift, its progress and a running line of every gift. Gifts becomes a vertical
  milestone timeline (fewest points first, "You are here" between milestones), each gift a card
  that opens in place to a bigger picture and **Details**. Gifts get an optional description
  (0–1,000 characters) set in the panel. Six sample gifts (Steam Iron 500 … Motorcycle 10,000) for
  both lists come from `supabase/scripts/sample-gifts/seed.mjs`, which the owner runs. Built
  2026-12-25 (migration `20261225000032`, `supabase/CONTRACT-0024.md`), live since
  then (checked on 2026-12-27)
- ADR-0023 messages inside a cash dispute — accepted 2026-12-23: each disputed redemption has
  one thread that the redeemer, the receiver and the admin read and write (text, 1–500
  characters). The two people write only while it's `DISPUTED`; after the decision it's read only
  for them. The admin's resolve note now goes into the thread as Pantan's decision, so both people
  see it. "I didn't get the cash" takes an optional "What happened?" first message. Pantan's
  messages alert and push both people; a person's message alerts the other in the app. Built
  2026-12-23 (migration `20261223000031`, `supabase/CONTRACT-0023.md`), live since
  then (checked on 2026-12-27)
- ADR-0022 milestone gifts — accepted 2026-12-23: Pantan sets gifts per role in the admin panel
  (e.g. Bicycle 500, Motorcycle 1,000); electricians and dealers redeem them from the same points
  as cash, the admin marks each request delivered or rejected (rejected returns the points). A
  Home card and a Gifts screen replace ADR-0015 §2's display-only levels. Built 2026-12-23
  (migration `20261223000030`, `supabase/CONTRACT-0022.md`), live since then (checked on 2026-12-27).
  Its My Rewards link, Gifts list layout and "no live seed" are **superseded by ADR-0024**
- ADR-0021 electrician IDs start with EL- — accepted 2026-12-23: sign-up generates `EL-1xxxx`;
  existing electricians keep their digits (PAN-10245 → EL-10245); a typed old `PAN-nnnnn` still
  reads as `EL-nnnnn`, and the admin searches find it. Product and box codes
  (`PAN-XXXX-XXXX-XXXX`) don't change (ADR-0026 later made the prefix changeable for new
  batches). Built 2026-12-23 (migration `20261223000029`), live since then (checked on 2026-12-27)
- ADR-0020 Home banners per role — accepted 2026-12-23: the admin picks which roles
  (Electrician, Dealer, Distributor; all three by default) see each banner, and
  `get_home_banners` filters by the caller's role; existing banners stay for everyone. Built
  2026-12-23 (migration `20261223000028`, `supabase/CONTRACT-0020.md`), live since then (checked
  on 2026-12-27)
- ADR-0019 admin edits Terms, Privacy, FAQs and Help & Support details — accepted 2026-12-21;
  built 2026-12-21 (migration `20261221000027`, `supabase/CONTRACT-0019.md`, the panel's Content
  page), live since then (checked on 2026-12-27)
- ADR-0018 push for every cash event — accepted 2026-12-21: completed, auto-completed,
  cancelled, expired, disputed and resolved redemptions, plus claims paid or rejected, each push
  to the people involved
- ADR-0017 in-app PDF viewing — accepted 2026-12-21: tapping a PDF shows it inside the app at
  once; Download and Share stay as options (supersedes ADR-0012 §2's "opens in the phone's PDF
  app")
- ADR-0016 push notifications — accepted 2026-12-21: free FCM pushes for redemption requests
  (to the receiver) and the receiver's answer (to the redeemer); Android only; the in-app alerts
  stay
- ADR-0015 — accepted 2026-12-18:
  - a distributor's claim invoice is optional (Pantan's `require_claim_invoice` setting is off)
  - milestone levels on My Rewards for electricians and dealers, based on lifetime points
    earned, set by Pantan in the admin panel, display only (**superseded by ADR-0022**)
- ADR-0014 owner feedback — accepted 2026-12-17:
  - a cash handshake: the receiver answers Give cash / Decline, the redeemer slides to confirm,
    and the redeemer's app is locked meanwhile
  - distributors approve new dealers (**superseded by ADR-0025**: Pantan's admin approves them)
  - admins can pause or terminate users
  - live in-app alerts
  - stricter sign-up step checks
  - admin-panel changes: a claim-paid Notes field, a QR batch On/Off switch, a new label
    layout, alarms, filters and a Transactions page
  - push notifications are only proposed
- ADR-0013 dealer box codes and dealer approval of electricians — accepted 2026-12-01:
  - two QRs per box: a box code on top that only dealers scan, and a product code inside that
    only electricians scan (partly superseded by ADR-0026: one dealer code per carton, with units
    per carton set per product, default 1)
  - new electricians need their dealer's approval, browsing as guests meanwhile
- ADR-0012 app customisation and feature flags — accepted 2026-12-01:
  - picture banners
  - uploaded PDF catalogues and brochures
  - catalogue editing (groups and products)
  - nine on/off feature flags enforced by the server

  All of it runs from the admin panel, within the free plan's file limits.
- `rules/reward-rules.yaml` — rewritten for ADR-0008. 11 of 20 `confirmed`, 6 `partial`,
  3 `pending` (expiry, product returns, reward budget).
- `ui/screens.yaml` — rewritten: the 90 prototype screens mapped to route names and build-spec
  sections.
- `domain/*.schema.json`, `api/openapi.yaml`, `admin-panel-scope.md`, `ui/tokens.json` —
  **stale** (pre-ADR-0008). The working contract is the `PantanApi` TypeScript interface in
  `apps/mobile/src/api/types.ts`; Phase 2 regenerates these from it.
- `xyz-rewards-prototype.html` — superseded by `pantan-rewards-prototype_4.html`.

## What still blocks full sign-off

- Build spec §13 placeholders, all in `apps/mobile/src/config/app.ts`: auto-complete hours,
  review time text, support phone and hours, social links, About/Privacy/Terms text, Android
  package name, font family.
- An email sender (custom SMTP) for the sign-up code. On the free plan Supabase's default
  email can't be changed to show the code.
- Sign-up mobile verification provider. Deferred by ADR-0009; MSG91 or another
  DLT-registered sender, via Supabase's Send SMS hook.
- 3 BRD-R12 rules still `pending` (expiry, product returns, budget ceiling) and fraud
  thresholds within rule 16.
- ADR-0002 Q1 (legacy data migration) — still unanswered.

These ADR-0010 catalogue gaps don't block launch; the owner said on 2026-11-29 they'll be
filled in later:

- **Points and MRP:** set from the admin portal (`admin_set_group_points`,
  `admin_update_product`).
- **Names for the 11 left-out model numbers, the ~22 missing descriptions, and confirming
  P-206 is 6A:** fix the sheet, then re-run `import_catalogue.py` and `npm run seed`.
  Products keep their QR numbers and points.
