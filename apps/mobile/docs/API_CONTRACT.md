# Pantan Rewards API contract

> **Generated** from `src/api/types.ts` by `scripts/gen-api-contract.mjs`. Don't edit by hand.

`PantanApi` is the Phase 1 → Phase 2 contract (build spec §11.1, ADR-0008 §6). Screens call
hooks, hooks call `api`, and `api` implements this interface: the on-device mock
(`src/api/mock`) and Supabase (`src/api/supabase`, ADR-0009), with **no screen changes**.

All payloads are plain JSON with ISO-8601 timestamps. Every method can throw `ApiError`
`{ code, message, meta? }`; `NETWORK` is possible on any call.


## Session & auth

| Method | Params | Returns | Errors | Notes |
|---|---|---|---|---|
| `getSession` | `—` | `Session \| null` | — |  |
| `login` | `p: { role: Role; identifier: string; password: string }` | `Session` | `INVALID_CREDENTIALS`, `ROLE_MISMATCH`, `PENDING_APPROVAL` |  |
| `logout` | `—` | `void` | — |  |
| `requestPasswordReset` | `email: string` | `void` | — |  |
| `sendSignupOtp` | `target: SignupTarget` | `{ resendInSec: number }` | `MOBILE_TAKEN`, `VALIDATION ` | (field email, reason taken). |
| `verifySignupOtp` | `target: SignupTarget, code: string` | `{ verificationToken: string }` | `WRONG_CODE` |  |
| `isUsernameAvailable` | `username: string` | `boolean` | — |  |
| `registerElectrician` | `p: RegisterElectrician` | `Session` | — |  |
| `lookupDistributor` | `distributorId: string` | `PartnerSummary` | `NOT_FOUND`, `NOT_ACTIVE` |  |
| `registerDealer` | `p: RegisterDealer` | `Session` | — |  |
| `registerDistributor` | `p: RegisterDistributor` | `{ applicationId: string }` | — |  |
| `getApplicationStatus` | `applicationId: string` | `ApplicationStatus` | — |  |
| `activateApprovedDistributor` | `applicationId: string` | `Session` | — | Addition: logs a just-approved distributor in (DistApproved "Go to Home"). |

## Profile

| Method | Params | Returns | Errors | Notes |
|---|---|---|---|---|
| `getMe` | `—` | `UserProfile` | — |  |
| `updateProfile` | `p: Partial<UserProfileEditable>` | `UserProfile` | — |  |

## Wallet & ledger

| Method | Params | Returns | Errors | Notes |
|---|---|---|---|---|
| `getWallet` | `—` | `Wallet` | — |  |
| `getLedger` | `q: { filter: LedgerFilter; cursor?: string }` | `Page<LedgerItem>` | — |  |

## Product scan (electrician)

| Method | Params | Returns | Errors | Notes |
|---|---|---|---|---|
| `verifyProductCode` | `codeOrPayload: string` | `ProductScanPreview` | `ALREADY_USED`, `NOT_ELIGIBLE`, `INVALID`, `WRONG_ROLE` |  |
| `claimProductPoints` | `qrId: string` | `ScanCredit` | — |  |

## Redemption — redeemer side

| Method | Params | Returns | Errors | Notes |
|---|---|---|---|---|
| `resolvePartnerQr` | `payload: string, expect: PartnerRole` | `PartnerSummary` | `INVALID`, `PAUSED`, `NOT_LINKED` |  |
| `createRedemption` | `p: { partnerId: string; points: number }` | `Redemption` | `BELOW_MIN`, `INSUFFICIENT`, `ACTIVE_EXISTS`, `PAUSED`, `NOT_LINKED` |  |
| `getRedemption` | `id: string` | `Redemption` | — |  |
| `getActiveRedemption` | `—` | `Redemption \| null` | — | My HELD (or CANCELLED_RETURNING / DISPUTED) outgoing redemption, if any. |
| `confirmCashReceived` | `id: string` | `Redemption` | — |  |
| `cancelRedemption` | `id: string` | `Redemption` | — |  |

## Redemption — receiver side (dealer / distributor)

| Method | Params | Returns | Errors | Notes |
|---|---|---|---|---|
| `listIncomingRedemptions` | `—` | `IncomingGroups` | — |  |
| `reportCashGiven` | `id: string` | `Redemption` | `WINDOW_CLOSED`, `INVALID_STATE` |  |
| `getMyQr` | `—` | `MyQr` | — |  |
| `setTakingRedemptions` | `on: boolean` | `void` | — |  |
| `getDistributorCard` | `—` | `DistributorCard` | — |  |

## Claims (distributor)

| Method | Params | Returns | Errors | Notes |
|---|---|---|---|---|
| `createClaim` | `p: { points: number; invoice?: LocalFile }` | `Claim` | — |  |
| `listClaims` | `—` | `Claim[]` | — |  |
| `getClaim` | `id: string` | `Claim` | — | Addition. |

## Content

| Method | Params | Returns | Errors | Notes |
|---|---|---|---|---|
| `getHomeBanners` | `—` | `Banner[]` | — | ADR-0020: only the banners for the caller's role (the server filters); none → the bundled banners (supabase/CONTRACT-0020.md) |
| `getOffers` | `—` | `OffersFeed` | — |  |
| `getOffer` | `id: string` | `OfferDetail` | — |  |
| `getCategories` | `—` | `CategoryPdf[]` | — |  |
| `getDocument` | `id: string` | `PdfDocument` | — |  |
| `getBrochures` | `—` | `Brochure[]` | — |  |
| `getDownloads` | `—` | `DownloadDoc[]` | — |  |
| `getProduct` | `id: string` | `Product` | — |  |
| `getProducts` | `category: CategoryId` | `Product[]` | — | Addition: CategoryProducts. |
| `getNotifications` | `—` | `NotificationItem[]` | — |  |
| `markAllNotificationsRead` | `—` | `void` | — |  |
| `markNotificationRead` | `id: string` | `void` | — | Addition: opening one notification marks it read. |
| `getFaqs` | `—` | `Faq[]` | — | ADR-0019: the admin's list and order; NOT_FOUND / NETWORK fall back to the bundled FAQs |
| `getContent` | `key: ContentKey` | `ContentBlock` | — | ADR-0019: `body` on terms/privacy (the admin's simple-format text), `support` details on support; NOT_FOUND / NETWORK fall back to the bundled block (supabase/CONTRACT-0019.md) |
| `submitIssue` | `p: { category: string; text: string; photo?: LocalFile; refId?: string }` | `{ ticketId: string; }` | — |  |

## Error codes

| Code | Meta |
|---|---|
| `NETWORK` |  |
| `UNAUTHENTICATED` |  |
| `NOT_FOUND` | auth & signup |
| `INVALID_CREDENTIALS` |  |
| `ROLE_MISMATCH` | meta: { actualRole: Role } |
| `PENDING_APPROVAL` | meta: { applicationId: string } |
| `WRONG_CODE` |  |
| `USERNAME_TAKEN` |  |
| `MOBILE_TAKEN` |  |
| `NOT_ACTIVE` |  |
| `VALIDATION` | meta: { field: string } |
| `ALREADY_USED` | meta: { usedAt: ISODate, byYou: boolean, productName: string } |
| `NOT_ELIGIBLE` |  |
| `INVALID` |  |
| `WRONG_ROLE` | redemption |
| `PAUSED` | meta: { partner: PartnerSummary } |
| `NOT_LINKED` | meta: { linked: PartnerSummary } |
| `BELOW_MIN` | meta: { min: number } |
| `INSUFFICIENT` | meta: { available: number } |
| `ACTIVE_EXISTS` | meta: { redemptionId: string } |
| `WINDOW_CLOSED` |  |
| `INVALID_STATE` | usage limits (ADR-0009 §12); meta: { retryAfterSec: number } |
| `RATE_LIMITED` |  |

## Domain types

Defined in `src/api/types.ts`: `Role`, `PartnerRole`, `UserStatus`, `Lang`, `ISODate`, `ApiErrorCode`, `Session`, `PartnerSummary`, `UserProfile`, `UserProfileEditable`, `SignupTarget`, `RegisterElectrician`, `RegisterDealer`, `RegisterDistributor`, `ApplicationStatus`, `Wallet`, `StatusKey`, `LedgerType`, `LedgerItem`, `LedgerFilter`, `Page`, `CategoryId`, `ProductKind`, `Product`, `ProductScanPreview`, `ScanCredit`, `RedemptionKind`, `RedemptionState`, `PartyRef`, `Redemption`, `IncomingGroups`, `MyQr`, `DistributorCard`, `LocalFile`, `ClaimStatus`, `Claim`, `DeepLink`, `Banner`, `OfferCardItem`, `NewProductCard`, `UpdateItem`, `OffersFeed`, `OfferDetail`, `CategoryPdf`, `PdfDocument`, `Brochure`, `DownloadDoc`, `NotificationTone`, `NotificationItem`, `Faq`, `ContentKey`, `ContentBlock`.

## Not part of the contract

`DemoControls` (`src/api/demo.ts`) drives the presenter's Demo Panel against the mock only. Phase 2 never implements it.
