# Pantan Electricals — mobile app + rewards engine

**Before doing anything else in this project, read `spec/README.md` in full**, then ADR-0008.
`spec/` is the source of truth for decisions and status. Since ADR-0008 (2026-11-02), the
client's build spec and final prototype in the repo root are the detailed source for Phase 1:
`PANTAN_REWARDS_BUILD_SPEC_1.md` for behaviour, `pantan-rewards-prototype_4.html` for visuals
and copy.

## What's in this repo, at a glance

- **`spec/`** — decisions and status. ADRs in `spec/decisions/` (read them in number order —
  later ones supersede earlier ones; accepted ADRs are never edited in place). Business rules in
  `spec/rules/reward-rules.yaml`, screen inventory in `spec/ui/screens.yaml`. `spec/README.md`'s
  "Current state" lists which spec files are stale since ADR-0008.
- **`PANTAN_REWARDS_BUILD_SPEC_1.md`** — the client's Phase 1 build spec. When it and the
  prototype disagree, the prototype wins on visuals and copy, the build spec on behaviour.
- **`pantan-rewards-prototype_4.html`** — the 90-screen final prototype. Each
  `<template id="tpl-X">` is screen X, and X is also the app's route name.
- **`apps/mobile`** — the Phase 1 app (Expo, React Navigation v7, mock API). Its `docs/`
  folder holds the screen checklist, API contract and demo script.
- **`apps/admin-panel`** — the basic admin web panel (ADR-0011): React, Vite and TypeScript.
  Its `src/api/types.ts` is the contract for every `admin_*` operation.
- **`supabase/`** — the Phase 2 backend (ADR-0009): SQL migrations, Edge Functions, and
  database tests that run on PGlite (`cd supabase && npm test`; no Docker needed). It's live
  on Supabase in Mumbai since 2026-11-29.
- **The product catalogue (ADR-0010)** — Pantan's sheet
  (`apps/mobile/SUB-PRODUCTS Descriptions (1).xlsx`) → `supabase/scripts/import_catalogue.py`
  → `apps/mobile/src/api/catalogue.json`. Both the mock and `supabase/seed.sql` load it.
  Points are set by Pantan in the database, never in code.
- **`archive/`** — the previous Expo Router app, kept for reference only.
- **Historical only:** `Pantan Electrical Mobile App - Concept Document.pdf` (the BRD) and
  `xyz-rewards-prototype.html` (the first prototype).

## Load-bearing facts (see `spec/` for the reasoning)

- **Stack:** React Native + Expo, one codebase with role-based navigation for Electrician,
  Dealer and Distributor (ADR-0001, ADR-0008). Phase 1 runs on a mock API. The Phase 2
  backend is **Supabase's free plan** (ADR-0009, which replaces ADR-0005's Firebase). It
  slots in by implementing `PantanApi` (`apps/mobile/src/api/types.ts`) **without touching
  screen code**. The one exception is sign-up, which verifies email for now (mobile OTP
  later).
- **₹0, no card, and every request is limited (ADR-0009 §12).** Clients call only
  `public.api(op, args)`. Each operation is a row in `app.api_ops` with its own limits. Never
  expose a table or grant another function to `anon`/`authenticated`. A new operation needs
  a row with limits.
- **A basic admin panel is built here, in `apps/admin-panel` (ADR-0011).** This supersedes
  ADR-0007's "not built in this repo" for that scope. The panel calls only `admin_*`
  operations through `public.api`. Admins are Supabase Auth users with
  `app_metadata.role = 'admin'`, and every admin action is written to `app.admin_audit`.
  The rest of build spec §14.2 is deferred.
- **Earning is instant.** Scanning an eligible QR credits points immediately; nobody approves
  (ADR-0008, rule 7).
- **Two kinds of code (ADR-0013, ADR-0026).** The **product code** inside each box is for
  electricians only; the **dealer code** on top is for dealers only, one per carton. Units per
  carton is set per product (default 1, i.e. one dealer code per box), and each batch keeps the
  ratio it was made with. Each kind earns its own points, set separately by Pantan; dealer points
  are per product, so they apply to every unscanned dealer code of it. The code prefix (`PAN`)
  can be changed for new batches; each batch keeps its own.
- **A dealer approves each new electrician (ADR-0013).** Until then the electrician is a
  **guest**: he can browse, but points, scanning and redeeming are locked, and the server
  enforces it.
- **The admin panel customises the app (ADR-0012).** That covers banners, PDFs, the
  catalogue (the database is now the catalogue's source of truth) and feature flags. The
  server enforces flags through `app.api_ops`.
- **Redemption is a cash handshake (ADR-0014, superseding ADR-0008's "no receiver button").**
  The redeemer scans the receiver's QR, points go on hold and the redeemer's app locks. The
  receiver answers Give cash / Decline. After Give cash, the redeemer slides "I received the
  cash" (or it auto-completes). The receiver's answer never moves points by itself. Same engine
  electrician → any dealer (min 100) and dealer → their one linked distributor (no minimum).
  Distributors claim from Pantan; the admin pays. Pantan is the only actor never reimbursed.
- **Pantan's admin approves each new dealer (ADR-0025, superseding ADR-0014's distributor
  approval).** The dealer still picks his distributor at sign-up and is linked to him. A dealer
  still approves each electrician (ADR-0013). Admins can pause (reversible) or terminate
  (permanent) any user.
- **Product-QR validation lives in exactly one module** (ADR-0006) — never inline a second
  "is this code used" check anywhere else.
- 9 of the 20 BRD-R12 rules are still `pending` or `partial` — `spec/rules/reward-rules.yaml`
  tags every one. Don't treat a pending rule as decided because it would be convenient.

## Working loop

Per `spec/README.md`: **spec → review → implement.** Change spec files first, let the person
review them, then implement against the spec. Don't invent a "reasonable default" for
something `spec/` marks as open; placeholders go in `apps/mobile/src/config/app.ts`, flagged.
If a prompt needs something `spec/` doesn't cover, say so and propose the spec change.
