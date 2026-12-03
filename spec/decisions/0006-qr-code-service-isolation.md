# ADR-0006: QR code validation is isolated in one service, not inlined at each call site

- **Status:** Accepted
- **Date:** 2026-09-27
- **Source:** Client decision, spec review session
- **Supersedes:** the implicit QR-uniqueness check described inline in ADR-0004/rules item 6
  and the original `POST /claims` operation in `api/openapi.yaml`
- **Affects:** `domain/qr_code.schema.json` (new), `api/openapi.yaml`, `ui/screens.yaml`
  (Scan, ScanResult), `rules/reward-rules.yaml` rule 6

## Context

As specced before this ADR, "is this QR code valid and unused" was not its own concern — it
was a side-effect check inside `POST /claims` (claim creation), described in prose as "reject
if `productQrCode` already appears on a prior claim." That has two problems:

1. **Two call sites need the same check and would each implement it separately.** The mobile
   flow shows a "Product Found" screen (`ScanResult`) *before* the electrician commits to
   submitting a claim — so the app must be able to validate a scanned code without creating a
   claim yet. As specced, there was no operation for that; `ScanResult` had nothing real to
   call, and the temptation is to write the validation logic twice (once for a "preview"
   lookup, once for real inside claim creation), which is exactly the kind of drift ADR-0003
   exists to prevent for reward arithmetic. The same argument applies here: two independent
   implementations of "is this code valid" can disagree.
2. **A QR code had no identity of its own.** Uniqueness was inferred by querying the `claims`
   collection for a matching string, rather than a dedicated record with its own lifecycle
   (`unused` → `claimed`). That makes "mark this code used" implicit and racy: two claims
   submitted for the same code in quick succession both see "no prior claim exists" unless the
   check and the claim-creation write happen inside one atomic operation on one authoritative
   record — which requires the record to exist as its own entity first.

The client's instruction was direct: keep QR code logic in a separate function/class, in one
place, not spread across whichever feature happens to need it.

## Decision

**1. `QrCode` is its own domain entity** (`domain/qr_code.schema.json`), not a bare string
field. It has its own lifecycle (`unused` → `claimed`), its own document, and is the
authoritative record of whether a given code has been used — `claim.schema.json` references it
by ID rather than re-deriving usage from a claims query.

**2. One backend module owns everything QR-related — parsing, format validation, lookup, and
the atomic unused→claimed transition.** Provisionally named `QrCodeService` (Cloud Functions,
ADR-0005), it exposes exactly two operations to the rest of the system:

- `validate(rawScannedValue): { valid: true, product, qrCode } | { valid: false, reason }` —
  read-only, does not mutate anything. Used to show `ScanResult` before any claim exists.
- `consume(qrCodeId, claimId): void` — the *only* code path in the entire system permitted to
  transition a `QrCode` from `unused` to `claimed`, run inside the same Firestore transaction
  that creates the `Claim`. No other function, endpoint, or script writes `QrCode.status`.

Nothing outside this module parses a raw scan payload, queries `QrCode` by code, or writes
`QrCode.status`. `POST /claims` (claim creation) and the new `POST /qr-codes/validate`
(pre-claim lookup) are both thin callers of this one module — neither re-implements the check.

**3. API surface reflects this as two operations, not one:**

- `POST /qr-codes/validate` — calls `QrCodeService.validate`. No claim is created. This is
  what `ScanResult` calls.
- `POST /claims` — internally calls `QrCodeService.validate` again (never trust a client-held
  result from step 1; state may have changed) then `QrCodeService.consume` atomically with the
  claim write. This is what "Submit Claim" calls.

## Rationale

- Matches the reward-arithmetic precedent in ADR-0003 exactly: a value that must never disagree
  between two callers gets exactly one implementation, imported, not duplicated.
- Separating `validate` (read-only) from `consume` (the one mutating transition) makes the
  race condition explicit and fixable in one place: `consume` is where a Firestore transaction
  or equivalent compare-and-set must live, not "wherever claim creation happens to be coded."
- Giving `QrCode` its own record, rather than inferring status from a claims-collection query,
  means "is this code used" is an O(1) lookup by ID, not a query that gets more expensive as
  the claims collection grows — and it gives QR generation (rule 6's still-pending half) a
  natural home to write into later, without redesigning claim creation when that's answered.

## Consequences

**Accepted costs**

- An extra document write at code-generation time (someone/something must create the `QrCode`
  record before it's ever scanned) — this did not exist as a distinct step before. Rule 6
  ("QR code generation... process") remains `partial`/pending exactly because *who* creates
  these records and *when* is still unanswered; this ADR only fixes what happens once a code
  exists and is scanned.
- `validate` is called twice per successful claim (once by the app for `ScanResult`, once
  again inside `POST /claims` for safety) — an accepted, deliberate cost, not an oversight: the
  alternative (trusting the first validate result) reopens the exact race condition this ADR
  exists to close.

**Enabled**

- `ScanResult` now has a real operation to call instead of nothing.
- A future "invalid/already-used" failure path in the `Scan` flow (flagged as missing in
  `ui/screens.yaml`'s `knownIssues` for that screen) can now be built directly against
  `POST /qr-codes/validate`'s `valid: false` response, with no further design needed.

## Open question

Whether `QrCodeService` lives inside `@pantan/domain` (shared with mobile, per ADR-0003) or is
Cloud-Functions-only server code depends on whether any *client-side* logic needs to interpret
a raw scan payload before sending it to the server (e.g. to distinguish "not a Pantan QR at
all" from "a Pantan QR that's already used" without a round trip). Not yet decided — treated
here as server-only until a client-side pre-check is actually specced.
