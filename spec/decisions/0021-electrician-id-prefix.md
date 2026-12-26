# ADR-0021: An electrician's ID starts with EL-

- **Status:** Accepted (2026-12-23, owner: an electrician's account ID should start with "EL",
  like dealers' "DL-" and distributors' "DS-")
- **Date:** 2026-12-23
- **Supersedes:** the electrician ID format `PAN-10245` in build spec §10.4 and §9 (the ID card,
  Profile, the side menu, sign-up's done screen, the receiver's request rows),
  `rules/reward-rules.yaml` rule 5's `idPrefix`, and ADR-0008 §5's "(`PAN-`)". Nothing else in
  those is reversed.
- **Unchanged:**
  - **Product and box codes** stay `PAN-XXXX-XXXX-XXXX` (ADR-0010 §3, ADR-0013). Only the
    electrician's account ID changes.
  - Dealers stay `DL-nnnn`, distributors `DS-nnnn`, pending distributors `AP-nnnnn`.
  - Clients call only `public.api`; no new operation, so no new `app.api_ops` row.

## Decision

**The format.** An electrician's ID is `EL-` and five digits, e.g. `EL-10245`. Sign-up generates
`EL-1xxxx`, random and unique, as it generated `PAN-1xxxx` before.

**Existing electricians keep their digits.** Every `PAN-nnnnn` electrician becomes `EL-nnnnn`
(PAN-10245 → EL-10245), once, in a migration. The ID already written into notification text
("Nabil Ahmed (PAN-10245) wants to join…") and into pushes not yet sent changes with it. The
admin audit log keeps what was true when it was written.

**Old IDs still work where an ID is typed.**

- Wherever the app or the server reads a typed or scanned ID (`normalise_code` /
  `normaliseCode`), `EL-12345`, `el12345` and an old `PAN-12345` all read as `EL-12345`. A
  product code has twelve characters after `PAN-`, so it's never mistaken for one.
- The admin panel's Users and Transactions searches find `EL-10245` from "PAN-10245", or the
  start of one ("PAN-102"), so old notes and screenshots still work. A search with no digits
  after `PAN-`, or one that looks like a product code's start, isn't read as an electrician ID; the
  text as typed is searched too, as before.
- An electrician's ID is still not a QR anyone scans: neither form is a product, dealer or
  distributor QR.

**Where it shows.** Everywhere the app shows an electrician's ID (ID card, Profile, side menu,
sign-up done, the dealer's request rows and party card, the admin panel's Users list) it shows
the `EL-` ID the server sends. The screens don't format or check the prefix themselves.

## Consequences

- Electricians who wrote down or shared their old ID see a new one. The digits are the same, so
  it's recognisable, and typing the old one still finds them where IDs are typed.
- Apps already installed on phones need no update: they show whatever ID the server sends. The
  demo (mock) app reseeds once, to its EL- IDs.
- The prototype and build spec still show `PAN-10245`; this ADR overrides them for the
  electrician ID only.
- A future operation that looks a user up by a typed ID must read it with `normalise_code`, so the
  old form keeps working.
