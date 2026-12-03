# ADR-0005: Backend runtime is Firebase — Firestore, Cloud Functions, Auth, Storage, FCM

- **Status:** Accepted
- **Date:** 2026-09-27
- **Source:** Client decision, spec review session
- **Supersedes:** nothing (ADR-0001/0002/0003 left "the backend" unspecified by design)
- **Affects:** `api/openapi.yaml` (implementation target), `domain/*.schema.json` (storage
  shape), ADR-0003's pipeline and CI gates

## Context

ADR-0001–0003 deliberately specified a **contract** (OpenAPI + JSON Schema, generated into
`@pantan/contracts`) without naming what runs behind it — "we own both sides" (ADR-0002) left
the server technology open. The client has now named it: **data storage is Firebase.**

This is a decision about the *implementation* behind `spec/api/openapi.yaml`, not a change to
the contract-first approach in ADR-0002/0003. The mobile and admin apps still depend only on
the generated client; neither talks to Firestore directly except where §3 below creates a
deliberate, narrow exception.

## Decision

1. **Firestore** is the primary datastore for all domain entities in `domain/*.schema.json`
   (users, products, brochures, promotions, claims, reward accounts, redemptions,
   reimbursements).
2. **Cloud Functions (2nd gen, HTTPS callable + triggers)** implement the operations defined in
   `api/openapi.yaml`. An OpenAPI operation maps to one callable function; the generated
   `@pantan/contracts` client calls these functions, not raw Firestore SDK calls, from the
   mobile and admin apps. This preserves ADR-0002's "one contract, no hand-written DTOs" rule
   — Firestore is an implementation detail of the server side of the contract, invisible to
   either app.
3. **Firebase Auth** provides phone-number/OTP sign-in (matching the Login/OTP screens already
   built in `xyz-rewards-prototype.html`). **Custom claims** carry `role` (`electrician` |
   `dealer` | `distributor` | `admin`) and, for electrician/dealer, the `dealerId` /
   `distributorId` they belong to. Role is asserted server-side at claim-set time by a Cloud
   Function, never chosen client-side.
4. **Firebase Storage** holds brochure PDFs and promotional artwork. The brochure viewer
   (flagged as the highest-risk screen in ADR-0001) reads a signed Storage URL returned by the
   contract, not a public bucket path.
5. **Firebase Cloud Messaging** delivers the push side of the Notifications screen already in
   the prototype (claim approved, redemption paid, new offer).
6. **Firestore Security Rules are not the authorization layer for writes that matter
   financially.** Claim approval, point crediting, and every reimbursement step in ADR-0004 §2
   happen inside Cloud Functions running with admin privileges, after the function itself
   checks the caller's custom-claim role. Security Rules exist only as a second, defence-in-
   depth backstop (e.g. a user cannot read another user's reward-account document) — they are
   not where reward arithmetic or approval logic lives. This directly follows from ADR-0003's
   point that reward arithmetic must have exactly one implementation: if both a Cloud Function
   and a client-writable Security Rule could credit points, that guarantee breaks.

## Rationale

- Keeps ADR-0002's central property intact: the electrician's app and the admin panel still
  cannot compute reward arithmetic differently, because neither computes it at all — both call
  the same Cloud Function, which calls `@pantan/domain` (ADR-0003), which loads
  `rules/reward-rules.yaml` at runtime.
- Firestore's document model maps cleanly onto the ledger-of-events shape ADR-0004 requires:
  a `claims` collection, a `redemptions` collection, and a `reimbursements` collection, each an
  append-mostly log, rather than a single mutable balance field that a Security Rule could race
  against.
- EAS Update (ADR-0001) plus Cloud Functions gives spec-driven content changes (promotions,
  brochures, reward-rule edits) a path to production without an app-store review, matching the
  BRD's expectation of frequent content changes.

## Consequences

**Accepted costs**

- Two generation targets now exist for the same contract: Cloud Functions must implement each
  `openapi.yaml` operation, and `@pantan/contracts` generates the client for it. A schema
  change is not "regenerate and done" — someone must also update the Function. ADR-0003's CI
  gate 2 (regenerate, fail on diff) catches the client side; it does **not** catch a Function
  that silently drifted from the operation it implements. This needs its own gate (contract
  tests against deployed Functions, e.g. via the Firebase emulator suite in CI) — not yet
  specified; tracked as follow-up.
- Firestore's lack of multi-document ACID transactions across the four ledger steps in
  ADR-0004 §2 means each step (Earn / Redeem / Reimburse tier 1 / Reimburse tier 2) must be its
  own Firestore transaction with its own idempotency key, not one big transaction spanning all
  four — they happen at different times by different actors, not atomically, by design.
- Firebase custom claims are cached in the client's ID token for up to an hour; a role change
  (e.g. a Dealer promoted or removed) is not instant. The admin panel must force a token
  refresh or the mobile app must re-authenticate after a role change, or a removed Dealer keeps
  functional access for up to an hour.

**Enabled**

- No separate auth service or user-store migration: Firebase Auth's phone/OTP provider is a
  direct implementation of the Login/OTP screens already built and confirmed in the prototype.
- Firestore's real-time listeners let the Electrician's points balance and the Dealer's
  pending-claims list update live without polling — matching the prototype's "Pending Dealer
  Approval" and notification-driven screens.

## Open question

If ADR-0002 Q2 resolves to "admin panel built by a separate vendor," that vendor needs either
direct Firestore access under rules this ADR treats as backstop-only (unacceptable per §6), or
a documented, versioned Cloud Functions API surface with its own auth story for third-party
callers. This is the same fork ADR-0003 already flagged for the shared-package strategy;
Firebase makes the "serve it as an API instead" branch concrete: it means Cloud Functions HTTP
endpoints with API-key or OAuth client-credential auth, not just "a shared npm package."
