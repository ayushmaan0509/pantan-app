# ADR-0007: The admin panel is a separate project, outside this repository's scope

- **Status:** Accepted
- **Date:** 2026-09-27
- **Source:** Client decision, spec review session
- **Resolves:** ADR-0002 Q2 ("who builds the admin panel — this team, or a separate vendor?")
- **Supersedes:** ADR-0003's monorepo layout (admin no longer lives under `/apps/admin` in
  this repo); ADR-0005's open question about serving arithmetic as an API for a non-shared
  consumer
- **Affects:** `api/openapi.yaml` (now a published external interface), `ui/screens.yaml`
  (admin section removed), new `admin-panel-scope.md`

## Context

ADR-0002 named this exact fork and left it open:

> Q2. Who builds the admin panel — this team, or a separate vendor? *Same team:* the shared
> contract is enforceable... *Separate vendor:* the contract becomes a published interface...
> consumer-driven contract tests, a versioned/changelogged spec, and explicit compatibility
> commitments. The mobile app can no longer assume an atomic deploy.

ADR-0003 flagged the direct consequence for code sharing:

> If ADR-0002 Q2 resolves to "admin panel built by a separate vendor", the `/packages/domain`
> shared-code strategy is not available to them. In that case the arithmetic must instead be
> served as an API so both parties run identical logic.

ADR-0005 flagged the consequence for backend access:

> That vendor needs either direct Firestore access under rules this ADR treats as
> backstop-only (unacceptable per §6), or a documented, versioned Cloud Functions API surface
> with its own auth story for third-party callers.

The client has now resolved this directly: **the admin panel (React) will be built separately
— not as part of this project.**

## Decision

1. **This project's scope is the mobile app (Electrician/Dealer/Distributor, Expo/RN) and the
   Firebase backend** (Cloud Functions implementing `api/openapi.yaml`, Firestore, Auth,
   Storage, FCM — ADR-0005). The admin panel's implementation, its screens, its exact framework
   setup beyond "React" (already named in ADR-0001) are **not designed further in this repo.**
   `ui/screens.yaml`'s admin section is removed; what the admin panel is entitled to do is
   recorded instead in `spec/admin-panel-scope.md` (new), at the level of capability and API
   access, not screen design — designing those screens is the other project's job, not a gap
   in this one.

2. **`api/openapi.yaml`'s admin-facing operations become a published, versioned interface**, per
   ADR-0002's "separate vendor" branch, whether or not the separate project turns out to be an
   internal team or an external vendor:
   - Every admin-facing operation (anything under `/admin/*`, plus `/reimbursements/{id}/approve`
     and `/reject`) is covered by consumer-driven contract tests once the admin project exists
     to write them against.
   - A breaking change to any admin-facing operation requires a version bump on `info.version`
     and a changelog entry — not a silent schema edit. This does not yet exist as tooling; it is
     a required follow-up (see below), not implemented by this ADR.
   - `@pantan/domain`'s shared reward-arithmetic package (ADR-0003) is **not assumed available**
     to the admin project. Every value the admin panel needs — reward totals, per-tier
     reimbursement amounts, whether a value is within a configured cap — must be **served
     through the API**, computed server-side, never recomputed independently by the admin
     panel's own code. This is what makes ADR-0003's "cannot disagree" guarantee hold even
     though the admin panel is now a separate codebase: it never computes reward arithmetic
     itself, it only reads results.

3. **Auth for the admin panel remains Firebase Auth against the same Firebase project**, with a
   `role: admin` custom claim (ADR-0005 §3), calling the same Cloud Functions as everything
   else — this ADR treats "separate project" as *separate codebase and team*, not *separate
   infrastructure with no access to this Firebase project*. If the admin panel turns out to be
   built by a fully external vendor without access to this Firebase project, the API-key /
   OAuth client-credential fallback ADR-0005 already flagged is required instead — that is a
   bigger change than this ADR assumes and should be raised explicitly if it becomes true.

## Rationale

Nothing about "who writes the admin panel's code" needs to change how reward arithmetic is
computed, because ADR-0003 and ADR-0005 already put that computation behind an API rather than
in shared logic the admin panel would need to import. The only real consequence of this
decision is discipline: the API surface has to be treated as something another team depends on
sight-unseen, not something that can be casually reshaped alongside mobile-app changes.

## Consequences

**Accepted costs**

- Loses ADR-0003's "one change ships atomically across both apps" property for anything
  admin-facing. A schema change to, say, `Reimbursement` now needs the admin project informed
  and updated on its own schedule, not just a shared package bump.
- Contract-test tooling and a versioning/changelog process for `api/openapi.yaml` do not exist
  yet and are now required before the admin project can safely build against this contract.
  Tracked as follow-up; not blocking spec work, but blocking any real handoff.
- The admin panel's actual screens, its detailed UX, and its own technical decisions beyond
  "React" and "talks to this API" are genuinely outside this project's authority now. Do not
  guess at them here to fill a perceived gap — `admin-panel-scope.md` defines the boundary
  precisely so that temptation has a clear line to stop at.

**Enabled**

- The admin project can start on its own timeline, using `admin-panel-scope.md` and
  `api/openapi.yaml` as its brief, without waiting on or blocking this project's mobile/backend
  work.

## Required follow-up

- Add contract-test tooling (e.g. Dredd, or Spectral + a mock-server-based consumer test) so
  the admin project has something concrete to run against `api/openapi.yaml` before it exists
  as a live deployment.
- Add a `CHANGELOG.md` next to `api/openapi.yaml` and start versioning `info.version` on any
  breaking change from this point forward.
- Confirm whether "separate project" means an internal team or an external vendor — it changes
  whether §3's same-Firebase-project assumption holds (see Decision §3).
