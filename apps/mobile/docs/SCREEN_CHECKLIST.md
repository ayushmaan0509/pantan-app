# Screen checklist

Every screen in `pantan-rewards-prototype_4.html` (90 templates, sidebar order) and where it lives
in the app. **Built** = implemented against the HTML markup, copy and screenshots, typechecked and
linted. **Device** = walked through on a real Android phone (build spec §17 step 6). Device
checks haven't been done yet, so that column is empty.

| # | HTML screen | App route | Area | Built | Device |
|---|---|---|---|---|---|
| 1 | Splash | Splash | auth | ✅ | |
| 2 | Welcome | Welcome | auth | ✅ | |
| 3 | Login | Login | auth | ✅ | |
| 4 | ForgotPassword | ForgotPassword | auth | ✅ | |
| 5 | SignupRole | SignupRole | signup | ✅ | |
| 6 | SignupDetails | SignupDetails | signup | ✅ | |
| 7 | OTP | OTP | signup | ✅ | |
| 8 | SignupElectrician | SignupElectrician | signup | ✅ | |
| 9 | SignupDone | SignupDone | signup | ✅ | |
| 10 | SignupDetailsDealer | SignupDetails {role:DEALER} | signup | ✅ | |
| 11 | OTPDealer | OTP {role:DEALER} | signup | ✅ | |
| 12 | SignupDealer | SignupDealer | signup | ✅ | |
| 13 | SignupReview | SignupReview | signup | ✅ | |
| 14 | SignupDetailsDistributor | SignupDetails {role:DISTRIBUTOR} | signup | ✅ | |
| 15 | OTPDistributor | OTP {role:DISTRIBUTOR} | signup | ✅ | |
| 16 | SignupDistributor | SignupDistributor | signup | ✅ | |
| 17 | SignupReviewDistributor | SignupReviewDistributor | signup | ✅ | |
| 18 | DistApproved | DistApproved | signup | ✅ | |
| 19 | Main | Main | home | ✅ | |
| 20 | SideMenu | SideMenuHost (drawer) | home | ✅ | |
| 21 | HomeCampaign | Design reference only (not a route) | — | n/a | |
| 22 | Scan | Scan | redeem | ✅ | |
| 23 | ManualCode | ManualCode | redeem | ✅ | |
| 24 | ScanResult | ScanResult | redeem | ✅ | |
| 25 | ClaimSubmitted | ClaimSubmitted | redeem | ✅ | |
| 26 | ScanError | ScanError | redeem | ✅ | |
| 27 | Rewards | Rewards | redeem | ✅ | |
| 28 | Redeem | Redeem | redeem | ✅ | |
| 29 | RedeemScan | RedeemScan | redeem | ✅ | |
| 30 | RedeemConfirm | RedeemConfirm | redeem | ✅ | |
| 31 | RedeemWaiting | RedeemWaiting | redeem | ✅ | |
| 32 | RedeemDone | RedeemDone | redeem | ✅ | |
| 33 | RedeemCancelled | RedeemCancelled | redeem | ✅ | |
| 34 | RedeemDisputed | RedeemDisputed | redeem | ✅ | |
| 35 | RedeemPaused | RedeemPaused | redeem | ✅ | |
| 36 | History | History | redeem | ✅ | |
| 37 | Catalogue | Catalogue | content | ✅ | |
| 38 | CategoryProducts | CategoryProducts | content | ✅ | |
| 39 | ProductDetail | ProductDetail | content | ✅ | |
| 40 | Brochures | Brochures | content | ✅ | |
| 41 | BrochureViewer | PdfViewer {id:<brochure>} | content | ✅ | |
| 42 | Offers | Offers | home | ✅ | |
| 43 | OfferDetail | OfferDetail | home | ✅ | |
| 44 | CatalogueBrochure | PdfViewer {id:catalogue} | content | ✅ | |
| 45 | PdfSwitches | PdfViewer {id:switches} | content | ✅ | |
| 46 | PdfSockets | PdfViewer {id:sockets} | content | ✅ | |
| 47 | PdfMCBs | PdfViewer {id:mcbs} | content | ✅ | |
| 48 | PdfWires | PdfViewer {id:wires} | content | ✅ | |
| 49 | PdfFans | PdfViewer {id:fans} | content | ✅ | |
| 50 | PdfAccessories | PdfViewer {id:accessories} | content | ✅ | |
| 51 | Notifications | Notifications | home | ✅ | |
| 52 | Profile | Profile | profile | ✅ | |
| 53 | EditProfile | EditProfile | profile | ✅ | |
| 54 | Language | Language | auth | ✅ | |
| 55 | Help | Help | profile | ✅ | |
| 56 | ReportIssue | ReportIssue | profile | ✅ | |
| 57 | SocialMedia | SocialMedia | profile | ✅ | |
| 58 | About | About | profile | ✅ | |
| 59 | Privacy | Privacy | profile | ✅ | |
| 60 | Terms | Terms | profile | ✅ | |
| 61 | Downloads | Downloads | content | ✅ | |
| 62 | DealerHome | DealerHome | home | ✅ | |
| 63 | DealerSideMenu | SideMenuHost (drawer) | home | ✅ | |
| 64 | DealerNotifications | Notifications | home | ✅ | |
| 65 | DealerScan | DealerScan | redeem | ✅ | |
| 66 | DealerQR | DealerQR | home | ✅ | |
| 67 | DealerRewards | DealerRewards | redeem | ✅ | |
| 68 | DealerHistory | DealerHistory | redeem | ✅ | |
| 69 | DealerProfile | DealerProfile | profile | ✅ | |
| 70 | DealerRequests | DealerRequests | receiver | ✅ | |
| 71 | DealerRequestDetail | DealerRequestDetail | receiver | ✅ | |
| 72 | DealerCancelNotice | DealerCancelNotice | receiver | ✅ | |
| 73 | DealerReported | DealerReported | receiver | ✅ | |
| 74 | DealerSettle | DealerSettle | redeem | ✅ | |
| 75 | DealerSettleWaiting | DealerSettleWaiting | redeem | ✅ | |
| 76 | DealerSettleDone | DealerSettleDone | redeem | ✅ | |
| 77 | DealerSettleCancelled | DealerSettleCancelled | redeem | ✅ | |
| 78 | DistHome | DistHome | home | ✅ | |
| 79 | DistSideMenu | SideMenuHost (drawer) | home | ✅ | |
| 80 | DistNotifications | Notifications | home | ✅ | |
| 81 | DistQR | DistQR | home | ✅ | |
| 82 | DistRewards | DistRewards | redeem | ✅ | |
| 83 | DistHistory | DistHistory | redeem | ✅ | |
| 84 | DistProfile | DistProfile | profile | ✅ | |
| 85 | DistRequests | DistRequests | receiver | ✅ | |
| 86 | DistRequestDetail | DistRequestDetail | receiver | ✅ | |
| 87 | DistCancelNotice | DistCancelNotice | receiver | ✅ | |
| 88 | DistReported | DistReported | receiver | ✅ | |
| 89 | DistClaim | DistClaim | receiver | ✅ | |
| 90 | DistClaimDone | DistClaimDone | receiver | ✅ | |

Plus app-only screens from build spec §12: **DemoPanel** (overlay) and **DemoQrCodes** (route), both ✅.
