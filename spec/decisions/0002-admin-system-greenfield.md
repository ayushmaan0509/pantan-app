# ADR-0002: The admin system is greenfield, not a legacy system

- **Status:** Accepted, pending two open questions (Q1, Q2 below)
- **Date:** 2026-09-27
- **Source:** Client input, spec review session
- **Supersedes:** BRD p.12 (Existing Pantan Administration System), BRD confirmation item 6
- **Affects:** entire integration approach; risk register; scoping

## Context

The BRD was written on the premise that Pantan Electricals has an **existing** administration
system that already manages content, promotions, brochures and user information, and that the
mobile app would consume from it without replacing it. BRD p.12 states the app "works
alongside" it and lists "Subject to confirmation of the existing system's capabilities" as a
caveat. BRD p.15 confirmation item 6 is "Existing administration system capabilities" —
i.e. the integration plan was explicitly built around *discovering* what a pre-existing system
could do.

Per client input on 2026-09-27, the admin panel **will be built in React in the near term.**

This makes the BRD's central integration premise obsolete as written. There is no legacy
capability set to discover. The integration risk does not disappear; it changes shape:

| | BRD assumed | Reality |
|---|---|---|
| Unknown | What the legacy backend can do | Nothing — we own both sides |
| Primary risk | Building against a contract you cannot change | Mobile and admin drifting apart |
| Correct control | Anti-corruption layer over an unknown system | One shared, generated contract |
| Who designs the API | Reverse-engineered from legacy behaviour | We do, from the spec |

## Decision

Treat the admin panel as **a second frontend we own**, developed in the same repository against
the **same generated contract** as the mobile app.

Concretely:

1. There is no anti-corruption layer. The contract in `spec/api/openapi.yaml` is designed to
   the mobile app's needs, and the admin panel is a consumer of it — not the other way round.
2. The domain layer (`@pantan/domain`) is shared. Reward arithmetic, eligibility predicates
   and expiry logic have exactly one implementation, imported by both apps.
3. The contract package is generated from the spec and both apps depend on the generated
   artifact. Neither app hand-writes a DTO.

## Consequences

**The risk is now contract drift, not legacy incompatibility.** Drift is prevented by CI, not
by design: a breaking schema change fails both apps' compilation, and a spec-coverage gate
requires every OpenAPI operation to have a test on both sides.

**Sunk assumption to remove from planning.** Any estimate that included "discover and
integrate with the existing system" must be re-cut. That work is now "build a small admin
panel plus a contract", which is a different and better-understood task.

## Open questions — these block final acceptance of this ADR

**Q1. Does a legacy system exist, and does it still hold data that must be migrated?**

The BRD's wording ("managed as today", p.01 and p.12) implies a live legacy store. The
client's answer implies greenfield. Both can be true — a legacy store that holds today's
brochures and promotions, with a new React admin written to eventually replace it.

If a legacy store exists, this ADR is incomplete and needs a companion decision covering
read-only extraction and one-time migration into the new schema. **Do not assume greenfield
means "no data to migrate."** Brochure PDFs and promotional artwork are the likely candidates.

**Q2. Who builds the admin panel — this team, or a separate vendor?**

- *Same team:* the shared contract is enforceable, because one change ships atomically across
  both apps. The full ADR-003 pipeline applies.
- *Separate vendor:* the contract becomes a published interface. This changes the controls —
  consumer-driven contract tests, a versioned/changeloged spec, and explicit compatibility
  commitments. The mobile app can no longer assume an atomic deploy.

This answer materially changes both effort and risk. It should be settled before the admin
panel is scoped.

## Required follow-up

- Update BRD p.12 and confirmation item 6 to reflect greenfield reality, and mark the
  "existing system capabilities" discovery task as no longer required.
- Confirm whether the mobile app remains in scope for v1 (the BRD is explicit that the
  *rewards* module is not — see `spec/decisions/0004-rewards-in-v1.md`, to be written).
- Re-baseline the project plan. The gate 1 task "Requirement Discussion" (BRD p.30) now has
  a materially different content.
