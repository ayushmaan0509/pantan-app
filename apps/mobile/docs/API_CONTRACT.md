# Pantan Rewards API contract

> **Generated** from `src/api/types.ts` by `scripts/gen-api-contract.mjs`. Don't edit by hand.

`PantanApi` is the Phase 1 → Phase 2 contract (build spec §11.1, ADR-0008 §6). Screens call
hooks, hooks call `api`, and `api` implements this interface: the on-device mock
(`src/api/mock`) and Supabase (`src/api/supabase`, ADR-0009), with **no screen changes**.

All payloads are plain JSON with ISO-8601 timestamps. Every method can throw `ApiError`
`{ code, message, meta? }`; `NETWORK` is possible on any call.


## App config (ADR-0012 §4)

| Method | Params | Returns | Errors | Notes |
|---|---|---|---|---|
| `getAppConfig` | `—` | `AppConfig` | — | Before sign-in too. |

## Session & auth

| Method | Params | Returns | Errors | Notes |
|---|---|---|---|---|
| `getSession` | `—` | `Session \| null` | — | A guest electrician gets his session too (status PENDING_APPROVAL). |
| `login` | `p: { role: Role; identifier: string; password: string }` | `Session` | — |  |
| `logout` | `—` | `void` | — |  |
| `requestPasswordReset` | `email: string` | `void` | — |  |
| `sendSignupOtp` | `target: SignupTarget` | `{ resendInSec: number }` | `MOBILE_TAKEN`, `VALIDATION ` | (field email, reason taken). |
| `verifySignupOtp` | `target: SignupTarget, code: string` | `{ verificationToken: string }` | `WRONG_CODE` |  |
| `isUsernameAvailable` | `username: string` | `boolean` | — |  |
| `checkSignupDetails` | `p: { role?: Role; mobile?: string; username?: string; email?: string; gstin?: string }` | `SignupDetailsCheck` | `VALIDATION ` | ADR-0014 §6: checks the details step's fields before a code is sent. (role). |
| `registerElectrician` | `p: RegisterElectrician` | `Session` | — |  |
| `lookupDealer` | `dealerId: string` | `PartnerSummary` | `NOT_FOUND`, `NOT_ACTIVE` |  |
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

## Dealer approval, electrician side (ADR-0013 §2)

| Method | Params | Returns | Errors | Notes |
|---|---|---|---|---|
| `getMyDealerRequest` | `—` | `MyDealerRequest \| null` | — | Pending (guest) electrician. Null when he has no request. |
| `changeDealer` | `dealerId: string` | `MyDealerRequest` | `NOT_FOUND`, `NOT_ACTIVE`, `INVALID_STATE`, `LIMIT_REACHED` |  |

## Dealer approval, dealer side

| Method | Params | Returns | Errors | Notes |
|---|---|---|---|---|
| `listElectricianRequests` | `status?: 'PENDING' \| 'DECIDED'` | `ElectricianRequest[]` | — | Dealer. PENDING (default) or DECIDED. |
| `approveElectrician` | `requestId: string` | `ElectricianRequest` | `NOT_FOUND`, `INVALID_STATE` |  |
| `rejectElectrician` | `requestId: string, reason?: string` | `ElectricianRequest` | `VALIDATION ` | (field reason), NOT_FOUND, INVALID_STATE. |

## Dealer approval (ADR-0014 §3): Pantan's admin decides (ADR-0025), not the distributor

| Method | Params | Returns | Errors | Notes |
|---|---|---|---|---|
| `getMyDistributorRequest` | `—` | `MyDistributorRequest \| null` | — | Pending (guest) dealer. Null when he has no request. |
| `changeDistributor` | `distributorId: string` | `MyDistributorRequest` | `VALIDATION`, `NOT_FOUND`, `NOT_ACTIVE`, `INVALID_STATE`, `LIMIT_REACHED` | Re-sends his request naming another distributor. |
| `listMyDealers` | `—` | `MyDealer[]` | — | Distributor: his linked dealers, active or paused, by shop name ("My Dealers", ADR-0025). |

## Wallet & ledger

| Method | Params | Returns | Errors | Notes |
|---|---|---|---|---|
| `getWallet` | `—` | `Wallet` | — |  |
| `getLedger` | `q: { filter: LedgerFilter; cursor?: string }` | `Page<LedgerItem>` | — |  |

## Milestone gifts (ADR-0022, supabase/CONTRACT-0022.md) — electrician and dealer

| Method | Params | Returns | Errors | Notes |
|---|---|---|---|---|
| `listGifts` | `—` | `GiftsOverview` | `WRONG_ROLE` | Guests may look. |
| `redeemGift` | `giftId: string` | `{ request: GiftRequest; wallet: Wallet }` | — |  |
| `listMyGiftRequests` | `—` | `GiftRequest[]` | — | Newest first, at most 50. |

## Product scan (electrician)

| Method | Params | Returns | Errors | Notes |
|---|---|---|---|---|
| `verifyProductCode` | `codeOrPayload: string` | `ProductScanPreview` | `ALREADY_USED`, `NOT_ELIGIBLE`, `INVALID`, `WRONG_ROLE`, `WRONG_CODE_KIND`, `FEATURE_OFF` | ADR-0026: a code may carry any 2–4 letter prefix; the server decides which are valid. |
| `claimProductPoints` | `qrId: string` | `ScanCredit` | — |  |

## Box scan (dealer, ADR-0013 §1)

| Method | Params | Returns | Errors | Notes |
|---|---|---|---|---|
| `verifyBoxCode` | `codeOrPayload: string` | `ProductScanPreview` | — |  |
| `claimBoxPoints` | `qrId: string` | `BoxScanCredit` | — |  |

## Redemption — redeemer side

| Method | Params | Returns | Errors | Notes |
|---|---|---|---|---|
| `resolvePartnerQr` | `payload: string, expect: PartnerRole` | `PartnerSummary` | `INVALID`, `PAUSED`, `NOT_LINKED`, `NOT_ACTIVE ` | (meta.reason, meta.partner). |
| `createRedemption` | `p: { partnerId: string; points: number }` | `Redemption` | `BELOW_MIN`, `INSUFFICIENT`, `ACTIVE_EXISTS`, `PAUSED`, `NOT_LINKED`, `NOT_ACTIVE` |  |
| `getRedemption` | `id: string` | `Redemption` | — |  |
| `getActiveRedemption` | `—` | `Redemption \| null` | — | My HELD / CASH_GIVEN (else CANCELLED_RETURNING / DISPUTED) outgoing redemption, if any. |
| `confirmCashReceived` | `id: string` | `Redemption` | `INVALID_STATE ` | CASH_GIVEN → COMPLETED. (HELD: reason WAITING_FOR_RECEIVER). |
| `cancelRedemption` | `id: string` | `Redemption` | `INVALID_STATE ` | HELD → RETURNED (CANCELLED). (CASH_GIVEN). |
| `reportCashNotReceived` | `id: string` | `Redemption` | `INVALID_STATE` | "I didn't get the cash": CASH_GIVEN → DISPUTED (by REDEEMER). |

## Dispute messages (ADR-0023) — the redeemer or receiver of that redemption

| Method | Params | Returns | Errors | Notes |
|---|---|---|---|---|
| `listDisputeMessages` | `id: string` | `DisputeThread` | `NOT_FOUND ` | The thread (empty if it was never disputed). (not mine). |
| `postDisputeMessage` | `id: string, body: string` | `DisputeThread` | — |  |

## Redemption — receiver side (dealer / distributor)

| Method | Params | Returns | Errors | Notes |
|---|---|---|---|---|
| `listIncomingRedemptions` | `—` | `IncomingGroups` | — |  |
| `answerRedemption` | `id: string, answer: 'GIVE_CASH' \| 'DECLINE'` | `Redemption` | `VALIDATION`, `NOT_FOUND`, `INVALID_STATE` | HELD → CASH_GIVEN (GIVE_CASH) or RETURNED (DECLINE). |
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
| `getHomeBanners` | `—` | `HomeBanner[]` | — | Designed and picture banners in carousel order. |
| `getOffers` | `—` | `OffersFeed` | — |  |
| `getOffer` | `id: string` | `OfferDetail` | — |  |
| `getCategories` | `—` | `CategoryPdf[]` | — |  |
| `getDocument` | `id: string` | `PdfDocument` | — |  |
| `getBrochures` | `—` | `Brochure[]` | — |  |
| `getDownloads` | `—` | `DownloadDoc[]` | — |  |
| `getProduct` | `id: string` | `Product` | — | By model number or product code. ADR-0026: `imageUrl` when Pantan uploaded a picture. |
| `getProducts` | `category: CategoryId` | `Product[]` | — | Addition: CategoryProducts. ADR-0026: `imageUrl` when Pantan uploaded a picture. |
| `getNotifications` | `—` | `NotificationItem[]` | — |  |
| `markAllNotificationsRead` | `—` | `void` | — |  |
| `markNotificationRead` | `id: string` | `void` | — | Addition: opening one notification marks it read. |
| `getAlertsSince` | `since?: ISODate` | `AlertsSince` | — | ADR-0014 §5: live in-app alerts. Without `since`, items is empty (sets the starting point). |
| `registerPushToken` | `token: string` | `void` | — |  |
| `unregisterPushToken` | `token: string` | `void` | — | ADR-0016: on logout, before the session is cleared. Only the caller's own token. |
| `getFaqs` | `—` | `Faq[]` | — |  |
| `getContent` | `key: ContentKey` | `ContentBlock` | — |  |
| `submitIssue` | `p: { category: string; text: string; photo?: LocalFile; refId?: string }` | `{ ticketId: string; }` | — |  |

## Error codes

| Code | Meta |
|---|---|
| `NETWORK` |  |
| `TERMINATED` |  |
| `UNAUTHENTICATED` |  |
| `NOT_FOUND` | auth & signup |
| `INVALID_CREDENTIALS` |  |
| `ROLE_MISMATCH` | meta: { actualRole: Role } |
| `PENDING_APPROVAL` | meta: { applicationId: string } |
| `WRONG_CODE` |  |
| `USERNAME_TAKEN` |  |
| `MOBILE_TAKEN` |  |
| `AWAITING_DISTRIBUTOR_APPROVAL` |  |
| `TERMINATED` |  |
| `PAUSED` |  |
| `TERMINATED` |  |
| `NOT_ACTIVE` |  |
| `VALIDATION` | meta: { field: string } |
| `ALREADY_USED` | meta: { usedAt: ISODate, byYou: boolean, productName: string } |
| `NOT_ELIGIBLE` |  |
| `INVALID` |  |
| `WRONG_ROLE` |  |
| `WRONG_CODE_KIND` | meta: { kind: 'BOX' \| 'PRODUCT' } (the kind of the code scanned) |
| `FEATURE_OFF` | meta: { flag: FeatureFlag } |
| `LIMIT_REACHED` | meta: { reason: 'REQUESTS_PER_DAY' \| 'DEALER_PENDING' \| 'DISTRIBUTOR_PENDING' \| 'DISPUTE_MESSAGES'; limit: number } |
| `PAUSED` | meta: { partner: PartnerSummary } |
| `NOT_LINKED` | meta: { linked: PartnerSummary } |
| `BELOW_MIN` | meta: { min: number } |
| `INSUFFICIENT` | meta: { available: number } |
| `ACTIVE_EXISTS` | meta: { redemptionId: string } |
| `WINDOW_CLOSED` |  |
| `INVALID_STATE` | usage limits (ADR-0009 §12); meta: { retryAfterSec: number } |
| `RATE_LIMITED` |  |

## Domain types

Defined in `src/api/types.ts`: `Role`, `PartnerRole`, `UserStatus`, `Lang`, `ISODate`, `ApiErrorCode`, `Session`, `FeatureFlag`, `AppConfig`, `Gift`, `GiftsOverview`, `GiftRequestStatus`, `GiftRequest`, `DealerRequestStatus`, `MyDealerRequest`, `ElectricianRequest`, `MyDistributorRequest`, `MyDealer`, `AlertsSince`, `SignupField`, `SignupFieldCheck`, `SignupDetailsCheck`, `PartnerSummary`, `UserProfile`, `UserProfileEditable`, `SignupTarget`, `RegisterElectrician`, `RegisterDealer`, `RegisterDistributor`, `ApplicationStatus`, `Wallet`, `StatusKey`, `LedgerType`, `LedgerItem`, `LedgerFilter`, `Page`, `CategoryId`, `ProductKind`, `Product`, `ProductScanPreview`, `ScanCredit`, `BoxScanCredit`, `RedemptionKind`, `RedemptionState`, `PartyRef`, `Redemption`, `DisputeAuthor`, `DisputeMessage`, `DisputeThread`, `IncomingGroups`, `MyQr`, `DistributorCard`, `LocalFile`, `ClaimStatus`, `Claim`, `DeepLink`, `Banner`, `PictureBanner`, `HomeBanner`, `OfferCardItem`, `NewProductCard`, `UpdateItem`, `OffersFeed`, `OfferDetail`, `CategoryPdf`, `PdfDocument`, `Brochure`, `DownloadDoc`, `NotificationTone`, `NotificationItem`, `Faq`, `ContentKey`, `ContentBlock`, `SupportDetails`.

## Not part of the contract

`DemoControls` (`src/api/demo.ts`) drives the presenter's Demo Panel against the mock only. Phase 2 never implements it.
