# Admin panel — scope of control

- **Status:** Accepted, boundary document (not an ADR — records what ADR-0007 decided)
- **Date:** 2026-09-27
- **Audience:** whoever builds the admin panel — a separate project from this repository
  (ADR-0007). This is the brief: what it controls, what it doesn't, and exactly which API
  operations back each capability. It replaces a screen-by-screen UI spec on purpose — how the
  admin panel looks and is built is that project's decision, not this one's.

## What this document is not

It is not a UI spec, a wireframe set, or a component list. `ui/screens.yaml`'s admin section
was removed for exactly this reason (see ADR-0007) — this project stops at capability and API
surface. Build the admin panel's actual screens however fits that project.

## Stack, as already decided here

React (ADR-0001), talking to the Firebase Cloud Functions in `api/openapi.yaml` under
`/admin/*` plus the two reimbursement-approval operations below. Not React Native, not a mobile
app, never installed on a phone by an Electrician/Dealer/Distributor.

**Auth:** Firebase Auth against the same Firebase project, with a `role: admin` custom claim
(ADR-0005 §3) and a `permissions` array on `user.schema.json`'s `adminDetails` (see the table
below for which permission gates which capability). Whether sign-in is email/password or SSO
is undecided — phone/OTP like the mobile app is available but probably a poor fit for office
staff; not yet an ADR, the admin project can propose one.

## What the admin panel controls

| Capability | Required permission | API operations | Notes |
|---|---|---|---|
| Reward-programme oversight | `view_reports` | `GET /admin/reward-overview` | Current-state snapshot only; cadence/export format unconfirmed (BRD-R12 rule 20). |
| Approve/reject Distributor→Pantan settlement | `approve_reimbursements` | `GET /admin/reimbursements`, `POST /reimbursements/{id}/approve`, `POST /reimbursements/{id}/reject` | This is the exact "done via admin panel" step in the client's own reward-engine description — the single most load-bearing capability in this table. |
| Product catalogue content | `manage_catalogue` | `POST /admin/products`, `PUT /admin/products/{id}` | Read access (`GET /products`) is public to authenticated mobile users too; only writes are admin-gated. |
| Brochure content | `manage_brochures` | `POST /admin/brochures`, `PUT /admin/brochures/{id}` | Upload goes to Firebase Storage server-side (ADR-0005 §4); the admin panel never gets a raw Storage write credential. |
| Promotions / offers content | `manage_promotions` | `POST /admin/promotions` | Includes campaign fields (`rewardMultiplier`, `bonusPoints`, `showOnHomeCarousel`) — see `domain/promotion.schema.json`. |
| User & role management | `manage_users` | `GET /admin/users`, `PUT /admin/users/{id}/role` | Setting a role sets the Firebase custom claim server-side (ADR-0005 §3) — the admin panel never sets a claim directly. |
| Reward rules editing | `manage_reward_rules` | `GET /admin/reward-rules/{id}`, `PUT /admin/reward-rules/{id}` | Edits a single BRD-R12 rule's confirmed value in `rules/reward-rules.yaml` (e.g. the 500-point redemption minimum, the 1-point-=-₹1 conversion). ADR-0003: this is a runtime data edit, not a redeploy — but it is a live financial-parameter change. The backing Cloud Function is required to validate the new value and write an audit record (who, when, old value, new value); a raw file overwrite is not acceptable. |

Every row above already exists as a real operation in `api/openapi.yaml` — this table is a
readable index onto it, not a separate promise. If the admin project needs a capability not
listed here, that is a new operation to propose and add to `api/openapi.yaml` first, not
something to build against Firestore directly.

## What the admin panel does not control

- **It does not compute reward arithmetic.** Every number it displays or acts on — points
  totals, reimbursement amounts, cap checks — is read from the API, already computed
  server-side by `@pantan/domain` (ADR-0003, ADR-0007 §2). It must never re-derive these values
  independently, even for display purposes, because a second implementation is exactly the
  drift ADR-0003 exists to prevent.
- **It does not touch QR codes.** `QrCodeService` (ADR-0006) has exactly two callers,
  `POST /qr-codes/validate` and `POST /claims`, both mobile-only operations. There is no
  admin-facing QR operation and none should be added without a new decision.
- **It does not approve individual claims.** Claim approval (`POST /claims/{id}/approve`) is a
  Dealer action, in the mobile app, not an admin capability — the admin panel only sees the
  tier-2 *reimbursement* approval, several steps downstream of that.
- **It does not mark a Redemption or a tier-1 Reimbursement as paid.** Those are Dealer and
  Distributor mobile-app actions respectively (`POST /redemptions/{id}/mark-paid`,
  `POST /reimbursements/{id}/mark-paid`). The admin panel's only "paid" action in the chain is
  the tier-2 approval, which triggers Pantan's own payment to the Distributor.
- **It does not have direct Firestore access**, read or write, for anything in the table above.
  Firestore Security Rules are backstop-only (ADR-0005 §6); the admin panel is a client of the
  API like every other consumer, not a privileged direct-database client.

## Change control

Per ADR-0007, everything the admin panel depends on in `api/openapi.yaml` is a published
interface: a breaking change requires a version bump and a changelog entry (tooling for this is
a required follow-up on ADR-0007, not yet built). If the admin project is external to this
team, raise that explicitly — ADR-0007 §3 assumes same-Firebase-project access, which a fully
external vendor may not have.
