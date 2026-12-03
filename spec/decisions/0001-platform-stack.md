# ADR-0001: Mobile target platform is React Native with Expo

- **Status:** Accepted
- **Date:** 2026-09-27
- **Source:** Client decision, spec review session
- **Supersedes:** nothing
- **Affects:** BRD p.12 (integration), p.15 (gated plan)

## Context

The BRD (p.03, p.04) commits to a single primary user — the electrician/customer — reached
through a mobile app. It does not name a platform. Field electricians are assumed to be on
predominantly Android handsets, with unreliable connectivity and intermittent data.

Choosing the platform determines the codegen targets for the whole spec pipeline: JSON Schema
generates TypeScript for the domain layer, OpenAPI generates the typed API client, and design
tokens must compile to React Native styles as well as CSS.

## Decision

The mobile app is **React Native with Expo**, TypeScript, Expo Router for navigation.

The admin panel is **React** (Vite) and shares the same TypeScript domain and contract
packages — see ADR-0003.

## Rationale

- One TypeScript type graph across mobile and admin. The generated contract package
  (`@pantan/contracts`) is consumed unchanged by both, so a schema change surfaces as a
  compile error in one or both apps rather than as a silent runtime mismatch.
- Expo keeps the build on EAS Update, which allows shipping spec-driven UI changes to
  electricians without an app-store review cycle. This matters because the BRD anticipates
  frequent content changes (promotions, brochures) driven by the admin panel.
- JSON Schema and OpenAPI codegen into TypeScript directly. No intermediate language.

## Consequences

**Accepted costs**

- The brochure reader (BRD p.09, a paginated PDF viewer with page indicator and prev/next)
  is the highest-risk screen in this stack. Third-party PDF viewers vary in quality and
  bundle size. This must be proven with a spike before it is committed to the spec as a
  solved problem. See `spec/decisions/0007-brochure-renderer.md` (to be written).
- Expo's `expo-camera` QR scanning needs a device test, not a simulator test. The scan-claim
  loop (BRD R2, R6) therefore has no viable automated E2E path and will rely on unit tests
  plus manual device verification.
- The BRD's "works alongside the existing administration system" language is now wrong and is
  superseded by ADR-0002.

**Enabled**

- Single shared reward-arithmetic implementation, so the points an electrician sees in the app
  and the points a dealer approves in the admin panel cannot disagree. See ADR-0003.
