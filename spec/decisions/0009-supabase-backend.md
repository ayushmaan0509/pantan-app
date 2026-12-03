# ADR-0009: Phase 2 backend on Supabase's free plan; email-verified sign-up now, mobile OTP later

- **Status:** Accepted
- **Date:** 2026-11-28
- **Source:** Project owner, 2026-11-28. The backend must run at no cost with no payment card
  on file, for up to about 500 users, with performance as the priority. SMS OTP at sign-up is
  deferred; email verification replaces it for now, and mobile OTP must be addable later.
  Accepted the same day. §12 (usage limits) was added at acceptance, at the owner's request.
- **Supersedes (on acceptance):** ADR-0005 (Firebase backend) in full. Build spec §14.1
  (Firebase). The sign-up mobile-OTP step in build spec §9.1 and §10.4, until mobile OTP ships
  (§6 below). ADR-0008 §6 stays in force: `PantanApi` is still the contract, now implemented
  by Supabase instead of Firebase.
- **Affects:** `apps/mobile/src/api` (new `supabase/` implementation and a small contract
  change), `apps/mobile/src/config/app.ts`, the sign-up screens (SignupDetails, OTP) and their
  copy, a new `supabase/` folder at the repo root, `CLAUDE.md`, `spec/README.md`

## Context

ADR-0005 chose Firebase. Two facts make it unworkable under the owner's constraints:

1. **Cloud Functions and Cloud Storage aren't available on Firebase's free Spark plan.** The
   Blaze plan has the same free allowance but requires a billing account with a card. ADR-0005
   §6 requires every point movement to run server-side, so Firebase without a card can't run
   the reward engine safely. The only alternative on Spark is letting clients write balances
   behind Security Rules, which ADR-0005 §6 rejects for money.
2. **Since September 2024, Firebase Phone Auth needs a billing account** even at low volume.

The owner's constraints (2026-11-28) are: no payment card, ₹0 running cost, up to about 500
users, and performance first.

Three options were compared:

| Option | Card needed | Server-side point logic | Verdict |
|---|---|---|---|
| Firebase Blaze | Yes | Cloud Functions | Breaks the no-card rule |
| Firebase Spark only | No | None: clients write balances | Unsafe for a cash-backed rewards system |
| Firebase Spark + a separate free server | No | On the other server | Works, but two vendors to run and monitor |
| **Supabase free plan** | **No** | **Postgres functions** | **Chosen** |

Supabase's free plan, as published on 2026-11-28, includes:

- 500 MB Postgres
- 1 GB file storage
- 5 GB egress
- 50,000 monthly auth users
- 500,000 Edge Function calls a month
- unlimited API requests
- the Mumbai region (`ap-south-1`)

Its limits are:

- a shared CPU with 500 MB RAM
- the project pauses after 7 days with no activity
- no automatic backups
- the built-in mailer sends 2 emails an hour
- community support only

## Decision

1. **Supabase's free plan in Mumbai (`ap-south-1`) is the Phase 2 backend.** It provides
   Postgres, Auth, Storage, Realtime, Edge Functions and `pg_cron`. No card is attached.
   Moving to a paid plan later is a billing change, not a code change. The owner creates and
   owns the account and the project.

2. **Money logic lives in Postgres functions.** Each of these is a `SECURITY DEFINER` function
   called over RPC, running in one database transaction:
   - scan credit
   - creating, confirming, cancelling and reporting on a redemption, and auto-completing it
   - submitting a distributor claim and paying it
   - approving a distributor

   The app never writes balances, ledger rows or redemption state. Row-level security gives
   clients read-only access to their own rows. ADR-0005 §6's rule, one server-side
   implementation of reward arithmetic, still holds; it moves from Cloud Functions into the
   database.

   Tunable values are rows in a `settings` table that the functions read, not literals in
   code. These include `AUTO_COMPLETE_HOURS`, the 100-point electrician minimum and the
   cancellation-report window. Placeholders from ADR-0008 can then change without a deploy.

3. **ADR-0006 still holds.** All product-QR validation and consumption lives in one SQL
   module, the `qr` schema. Its `claim_product_code` function is the only code that consumes
   a code, and `verify_product_code` is its read-only partner. No other function, policy or
   app code checks whether a code is used.

4. **`PantanApi` stays the contract.** A `SupabaseApi` in `apps/mobile/src/api/supabase/`
   implements it, and `EXPO_PUBLIC_API_MODE=supabase` selects it. The mock API stays, for the
   demo build and for tests. Screens don't change, except for the sign-up change in §5.

5. **Sign-up verification for now: email.**
   - Email becomes required at sign-up. Supabase Auth verifies it with a 6-digit code (email
     OTP).
   - The mobile number is still collected and stored, but recorded as unverified:
     `mobile_verified_at` is null.
   - Login stays username or email plus password (ADR-0008).
   - **Contract change:** `sendSignupOtp` and `verifySignupOtp` take a target,
     `{ channel: 'email'; email } | { channel: 'mobile'; mobile }`, instead of a bare mobile
     number. `SIGNUP_VERIFY_CHANNEL` in `config/app.ts` picks the channel; it is `'email'` for
     now.
   - The OTP screen shows whichever address or number the code went to. The mock implements
     both channels.

6. **Mobile OTP later is designed in now.** Adding it is configuration, not rework:
   - Turn on Supabase phone auth with its **Send SMS hook**, pointing at an Edge Function that
     calls the chosen SMS provider (MSG91 or another sender registered on DLT).
   - Set `SIGNUP_VERIFY_CHANNEL` to `'mobile'`.

   The schema already carries `mobile_verified_at`, and the contract already accepts a
   `mobile` target.

7. **Username login runs in a `sign-in` Edge Function.** It resolves the username to an email
   and checks the role on the server, then signs the user in. Clients never see the
   username-to-email mapping. Supabase Auth itself only signs in by email.

8. **Other services:**
   - **Storage:** a public bucket for catalogue PDFs and banners, and a private bucket for
     invoices, profile photos and issue photos.
   - **Realtime:** a receiver sees an incoming held redemption without polling.
   - **`pg_cron`:** runs the redemption auto-complete timer and campaign bonuses.
   - **Push:** the Expo Push Service, which is free and needs no card.
   - **Email:** a free transactional email service as custom SMTP, because the built-in mailer
     sends only 2 emails an hour.

9. **Free-plan safeguards:**
   - A scheduled GitHub Actions job takes a daily `pg_dump` backup into private storage,
     because the free plan has no backups.
   - The same job pings the project weekly, so a quiet week can't pause it.
   - Queries are read-efficient: paged lists, and one call per screen where possible.

10. **Code layout and testing.** The `supabase/` folder at the repo root follows the Supabase
    CLI convention:
    - `migrations/`: the schema, RLS and functions
    - `functions/`: the Edge Functions
    - `seed.sql`: the demo data, matching the mock API's seed
    - tests

    The dev machine has no Docker, so the database functions are tested locally on PGlite
    (Postgres compiled to WebAssembly) with a stub `auth` schema. End-to-end tests run against
    the real free project.

11. **The admin portal (ADR-0007)** uses the same project with an `admin` role in the user's
    `app_metadata`. Admin-only actions are separate Postgres functions that check that role.

12. **Every request passes a usage limit (owner requirement, 2026-11-28).** Nobody, on
    purpose or by accident, can drive unlimited usage.

    - **One way in.** Clients can call exactly one database function, `public.api(op, args)`.
      It looks the operation up in the `app.api_ops` table, checks who may call it, applies
      its limits, and only then runs it. The tables live in schemas the HTTP API doesn't
      expose, so there is no other way in.
    - **Per-operation limits.** Every operation has a per-minute and a per-day limit, per
      signed-in user or, before sign-in, per IP address.
    - **Overall budgets.** Every user also has an overall budget across all operations.
      Anonymous traffic has a global hourly ceiling, so even spoofed IP addresses can't
      exceed it.
    - **Repeated failures are capped separately.** This covers unknown or already-used
      product codes and unknown distributor IDs, which also slows down code guessing.
    - **Sizes are bounded.**
      - Requests over 16 KB are refused.
      - Text fields have maximum lengths.
      - Lists are paged.
      - A daily job trims old notifications and expired limit counters.
    - **Auth and Storage have their own limits.** Supabase Auth's limits (emails per hour,
      sign-ups and verifications per IP) are versioned in `supabase/config.toml`. File
      buckets have size and type limits.
    - **The limits are data.** They're rows in `app.api_ops`, so they can be tuned without a
      code change.
    - **What the caller sees.** A call over a limit gets a new error code, `RATE_LIMITED`,
      with `meta.retryAfterSec`.

    With no card on file, going over a free-plan quota can't produce a bill; Supabase
    restricts the project instead. These limits exist so that misuse can't push the project
    into that state.

## Rationale

- **Cost:** it is the only option evaluated that runs the whole design for free with no card.

- **Performance**, the owner's priority:
  - **Point operations:** scan credit and every redemption step is one HTTPS call to a
    database in Mumbai, and the whole transaction runs inside Postgres. There is no function
    cold start, because the free Postgres instance is always on. One measurement from India
    to a Mumbai free-tier project (October 2026) found 5 ms median queries on an open
    connection and about 0.5 s for a first, cold connection.
  - **Firebase cold starts:** Firebase would route the same operations through Cloud
    Functions. Those cold-start, with reports of about 1 s or more for Node 2nd-gen, unless
    minimum instances are paid for, which needs a card anyway.
  - **Queries:** Postgres computes joins and sums in one query (wallet totals, history, admin
    reports). Firestore needs copies of the same data, or several reads, and each read counts
    against its free daily quota.

- **Where Firebase is better:** it is ahead on offline caching and real-time sync. The app
  already caches through TanStack Query. Its one live-update need, an incoming redemption, is
  covered by Supabase Realtime.

## Consequences

**Accepted costs**

- **Small server.** A shared CPU with 500 MB RAM is enough for about 500 users. If it isn't,
  the Pro plan needs a card.
- **Pausing.** The project pauses after 7 days with no activity. The keepalive covers quiet
  periods. If that job fails and nobody uses the app for a week, someone restores the project
  from the Supabase dashboard.
- **Backups are ours to run.** The daily dump is the only backup, and restoring from it is
  manual.
- **Support.** Help comes from community forums only.
- **Mobile numbers stay unverified until mobile OTP ships,** so a mistyped number isn't caught.
- **Email is required at sign-up.** This departs from the build spec and the prototype, where
  OTP goes to the mobile number and email is optional. Users without an email address they
  can read can't sign up.
- **Business logic is in SQL (plpgsql),** a different skill set from the app's TypeScript.
  Tests are the mitigation.
- **Username login goes through an Edge Function,** which can add a short cold start to some
  logins.
- **Email sending needs a third-party service** configured before launch, using Pantan's
  sending domain or a verified sender address.
- **The SQL migrations plus `PantanApi` become the authority for data shape.**
  `api/openapi.yaml` and `domain/*.schema.json` stay stale.

**Enabled**

- **Cost:** ₹0 running cost with no card on file.
- **Atomic money movements:** balance, ledger and redemption changes happen together in one
  transaction, or not at all.
- **Paid upgrade:** a paid plan later needs no code changes.
- **Mobile OTP:** it can be switched on later through configuration and one Edge Function.

## Open questions

- **Email service:** which free transactional email service to use, and which sender address
  or domain.
- **Mobile OTP, when it arrives:**
  - which SMS provider, and its DLT registration
  - whether users who signed up with email must then verify their mobile
- **Still open from ADR-0008:**
  - `AUTO_COMPLETE_HOURS` and the other build spec §13 placeholders
  - the 3 pending BRD-R12 rules: expiry, product returns and the budget ceiling

  These go into the `settings` table as flagged placeholders.
