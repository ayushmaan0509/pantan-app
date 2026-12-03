# ADR-0011: A basic admin panel, built in this repo

- **Status:** Accepted (2026-11-29, owner)
- **Date:** 2026-11-29
- **Source:** Owner request, 2026-11-29: "can we build a basic admin panel also so our project can
  near completion"
- **Supersedes:** ADR-0007 §1, for a basic panel only. ADR-0007 said the admin panel is a separate
  project, not built here.
- **Builds on:**
  - ADR-0008: claims, disputes and hold-and-confirm
  - ADR-0009: Supabase, `public.api`, usage limits, admin role in `app_metadata`
  - ADR-0010: catalogue, points set by Pantan, signed QR batches

## Context

The backend is live (ADR-0009), and the mobile app runs against it. Several things only an admin
can do:

- approve distributors
- pay distributor claims
- resolve disputes
- set product points
- generate printable QR codes

The backend already has the admin *actions* for these, as `admin_*` operations. There is no
screen to run them from, and no operations to *list* what is waiting.

Until a panel exists, every one of those jobs is a hand-written SQL query run by a developer.
The full portal in build spec §14.2 is large. A basic panel covering the daily jobs is what
stands between the project and a usable launch.

## Decision

1. **`apps/admin-panel` is a web app in this repo.**
   - Stack: React, Vite and TypeScript, with `@supabase/supabase-js`, on the same Supabase project.
   - It is a separate app from `apps/mobile` and shares no code with it.
   - If Pantan later commissions the full §14.2 portal, it can replace this panel and reuse the
     same operations.
2. **Admins sign in with email and password; there is no sign-up.**
   - An admin account is created in the Supabase dashboard under Authentication → Users → Add
     user, already confirmed.
   - Its `app_metadata` gets `{"role": "admin"}` (ADR-0009 §11).
   - The panel signs out any account without that role.
   - Admins have no `app.profiles` row and never appear as app users.
3. **The panel calls only `public.api`** (ADR-0009 §12).
   - No new table, function or grant is exposed to `anon` or `authenticated`.
   - Every new operation is a row in `app.api_ops` with per-minute and per-day limits, and with
     `access = 'admin'`.
   - The one storage change: admins may read the `invoices` bucket, so they can see claim invoices.
4. **Basic scope.** These modules are in:

   | Module | What the admin can do | Operations |
   |---|---|---|
   | Sign in | Email and password; admin role checked | Supabase Auth |
   | Dashboard | Counts: users by role and status, applications waiting, claims by status, open disputes, points credited today and in total, points on hold, QR codes used today | new `admin_dashboard` |
   | Distributor applications | List by status; approve (creates the Distributor ID) or reject with a reason | new `admin_list_applications`; existing `admin_approve_distributor`, `admin_reject_distributor` |
   | Claims | Queue by status, with the invoice; mark under review, approve, mark paid with a payment reference (UTR), or reject with a reason | new `admin_list_claims`; existing `admin_review_claim`, `admin_approve_claim`, `admin_pay_claim`, `admin_reject_claim` |
   | Disputes | Open disputes, with both parties and the amounts; resolve to the receiver or the redeemer | new `admin_list_disputes`; existing `admin_resolve_dispute` |
   | Users | Search by name, username, ID or mobile, and filter by role and status; see balance and recent ledger (read-only) | new `admin_list_users`, `admin_get_user` |
   | Points and products | Set each group's default points; per product, a points override, MRP, earns points on/off, active on/off | new `admin_list_products`; existing `admin_set_group_points`, `admin_update_product` |
   | QR batches | Generate up to 2,000 codes for a product; list batches; print a sheet of QR labels from the browser; void a batch | new `admin_list_qr_batches`; existing `admin_generate_qr_batch`, `admin_get_qr_batch`, `admin_void_qr_batch` |
   | Activity log | The last admin actions: who, what, when and the outcome | new `admin_list_audit` |

   These §14.2 modules are deferred:
   - blocking users
   - changing a dealer's distributor
   - fraud flags
   - PDF and brochure uploads
   - offers, banners and broadcasts
   - content editing
   - settings
   - CSV reports
   - multiple admin roles

5. **Every admin action is logged.**
   - `public.api` writes one row to a new private table, `app.admin_audit`, for every
     `access = 'admin'` call.
   - The row holds the admin's user ID and email, the operation, its arguments, and the outcome:
     `ok`, or the error code.
   - Read operations (`admin_list_*`, `admin_get_user`, `admin_dashboard`) aren't logged, to keep
     the table small. The exception is `admin_get_qr_batch`: it reveals printable codes, so it
     is logged.
   - The daily cleanup job keeps a year of rows.
6. **Lists are paged.**
   - Every `admin_list_*` returns at most 50 rows and a `nextCursor`, the same keyset style as
     `get_ledger`.
   - Search text is capped at 60 characters.
7. **QR labels are printed from the browser.**
   - The panel lays out a batch's codes as QR images, each with its code printed under it, on
     an A4 print sheet.
   - The browser's Print can save the sheet as a PDF.
   - The QR image encodes the bare code, e.g. `PAN-7100-000Z-ZAH0`, which the app's scanner
     reads.
8. **It runs locally for now.**
   - `npm run dev` serves it on this machine against the live project.
   - Hosting it at a public address (free static hosting, e.g. Cloudflare Pages) is a follow-up
     decision. The build is static files, so it can go anywhere.
9. **Tests.**
   - The new operations get PGlite tests in `supabase/tests/`, like every other operation.
     That includes a test that a non-admin gets `UNAUTHENTICATED` from each one.
   - The panel must type-check and build cleanly.

## Consequences

- **Accepted cost: this project now builds an admin tool,** which ADR-0007 had ruled out.
  Money-moving admin actions (paying claims, resolving disputes) now have a UI in this repo, so a
  bug there is ours.
- **Accepted cost: the audit table grows** by one row per admin action, which is small next to
  the ledger.
- `spec/admin-panel-scope.md` stays stale. This ADR and build spec §14.2 describe the admin side
  until the full portal is decided.
- Nothing in the mobile app changes.

## Open questions

- Hosting the panel at a public address, and who at Pantan gets admin accounts.
- Whether Pantan still wants the full §14.2 portal built separately (ADR-0007), or this panel
  grows into it.
