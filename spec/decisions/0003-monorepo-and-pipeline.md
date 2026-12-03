# ADR-0003: Monorepo layout and the spec-to-code pipeline

- **Status:** Accepted
- **Date:** 2026-09-27
- **Source:** Derived from ADR-0001 and ADR-0002
- **Affects:** repository structure, CI, release process

## Context

Two applications must stay consistent: the mobile app (electrician-facing) and the admin
panel (Pantan-facing). The specific consistency risk that matters commercially is reward
arithmetic. Per BRD R2 and R6, an electrician's points are credited only after a dealer
approves a claim, and per BRD R8 the electrician redeems against an accumulated balance.

If the app and the admin panel each implement that arithmetic separately, then a rate change
lands in one and not the other, and either the electrician is shorted or the programme
over-pays against a liability that the BRD (R9) states Pantan alone funds. That is a
financial defect, not a UI defect.

A shared implementation makes the defect structurally impossible.

## Decision

Single repository. Specs are the source of truth. Generated artifacts are committed;
hand-written DTOs are not permitted.

```
/spec                     source of truth, hand-edited
  /source                 extracted BRD text, for traceability to page numbers
  /decisions              ADRs
  /api/openapi.yaml       the contract, both apps
  /domain/*.schema.json   entity definitions
  /rules/reward-rules.yaml  the 20 BRD reward rules, declaratively
  /ui/tokens.json         design tokens
  /ui/screens.yaml        screen inventory + IA
/packages                 generated + shared
  /contracts              GENERATED from /spec/api and /spec/domain
  /domain                 reward arithmetic, eligibility, expiry — ONE implementation
  /ui-kit                 tokens compiled to RN styles + CSS
/apps
  /mobile                 Expo (ADR-0001)
  /admin                  React (Vite)
/tooling                  codegen scripts, lint config
```

### Pipeline

```
/spec/domain/*.json    ──(json-schema-to-typescript)──▶ @pantan/contracts types
/spec/api/openapi.yaml ──(openapi-typescript + orval)──▶ @pantan/contracts client
/spec/rules/*.yaml     ──(loaded at runtime)──────────▶ @pantan/domain
/spec/ui/tokens.json   ──(style-dictionary)───────────▶ @pantan/ui-kit

@pantan/domain  ──▶ imported by BOTH /apps/mobile and /apps/admin
```

The reward rules file is **loaded at runtime, not compiled in**. A rate change is a data edit
that requires no redeploy of the arithmetic. This is deliberate: BRD R12's 20 rules are
expected to be renegotiated, and a compiled-in rate would mean a release per negotiation.

## Consequences

**The single most important property:** the points an electrician sees in the app and the
points a dealer approves in the admin panel are computed by the same function over the same
rule file. They cannot disagree.

**CI gates.** These are what make this spec-driven rather than spec-decorative:

1. Spectral / Redocly lint on `openapi.yaml`
2. Regenerate contracts; fail on uncommitted diff — catches hand-edited generated code
3. `tsc --noEmit` across all packages and apps
4. Gherkin suite for reward arithmetic, run against the rule file
5. Spec-coverage: every screen in `spec/ui/screens.yaml` has an implementation; every OpenAPI
   operation has a test on both consumer sides

Gate 5 is the one that would have caught the IA conflict already present in the source
material: the prototype (BRD p.11) makes Scan and Rewards primary tabs, while BRD p.11
explicitly keeps Rewards out of navigation pending business rules. A spec-coverage gate
forces that contradiction to be resolved in a file, by a person, on the record.

**Accepted costs**

- Monorepo tooling overhead (Turborepo or Nx) before the first screen ships.
- Generated clients are large and awkward to debug; requires discipline to never edit them.
- The rule file is a runtime dependency. It must be validated on load, and a malformed rule
  must fail loudly rather than silently crediting zero points.

## Open question

If ADR-0002 Q2 resolves to "admin panel built by a separate vendor", the `/packages/domain`
shared-code strategy is not available to them. In that case the arithmetic must instead be
**served as an API** so both parties run identical logic. This is a real fork in the design
and must be settled before the admin panel is scoped.
