# ADR-0013: Dealers can scan product codes, and dealers approve new electricians

- **Status:** Accepted (2026-12-01, owner)
- **Date:** 2026-12-01
- **Source:** Owner request, 2026-12-01, with the owner's answers:
  - **QR codes:** two QRs per product box, settled 2026-12-01 after first trying a shared single
    code. One code on top of the box is for the dealer only; the other, inside, is for the
    electrician only. The dealer earns instantly and needs no approval.
  - **Sign-up:** the electrician enters or scans his dealer's ID.
  - **Guests:** a pending electrician can't scan.
- **Supersedes, in ADR-0008:**
  - "electricians self-register" (they now need their dealer's approval)
  - the rule that only electricians earn from scanning (dealers can now earn from the same code)
- **Unchanged from ADR-0008:**
  - Earning is instant; nobody approves a scan.
  - Redemption is hold-and-confirm.
  - An approved electrician redeems at any dealer (minimum 100).
  - Dealers redeem only at their linked distributor.
- **Touches:** ADR-0006 (the QR module stays the only place codes are checked), ADR-0010
  (signed codes and points), and ADR-0011/0012 (the admin panel).

## 1. Two codes per product box

| Code | Where | Who can scan it | Who earns |
|---|---|---|---|
| **Box code** | on top of the box | the **dealer only**, with his own "Scan box" scanner | the dealer, at once |
| **Product code** | inside the box, as today | the **electrician only** | the electrician, at once |

- **Neither can take the other's points.**
  - A dealer can't earn from the inside code, so he gains nothing by opening boxes.
  - An electrician can't earn from the outside code.
- **Wrong scanner, clear message.**
  - An electrician who scans a box code gets "This is the dealer's box code. Scan the code
    inside the box."
  - A dealer who scans a product code gets "This code is for electricians."
  - Neither counts as a failed scan, and neither uses the code up.
- **Same format, kind built in.** Both look like `PAN-XXXX-XXXX-XXXX`. The kind is part of what
  the secret signature covers, so a code can't be turned from one kind into the other.
  - Technically, box codes use the top half of each product's serial range: box serial = product
    serial + 2²⁴.
  - So box code #k and product code #k of a batch belong together, and each product still has
    millions of codes.
  - All codes printed so far are product codes.
- **Each code works once.** A repeat gets "already scanned", as today.
- **Generating a batch for N boxes** creates N box codes and N product codes from one click. The
  print page offers two sheets: **"Box labels (outside)"** and **"Product labels (inside)"**.
  Voiding a batch voids both.
- **Pantan sets dealer points separately from electrician points.**
  - A group gets a default "dealer points per box", and a product can override it, exactly like
    electrician points (ADR-0010).
  - Null means box codes for that product don't earn.
- **Dealer-earned points** land in the dealer's wallet as "Box scan" history rows. The dealer
  redeems them at his distributor through the usual flow (ADR-0008).
- **Stock tracking as a side effect:** each box scan records which dealer received that box.
  Pantan's reports can use it.
- **One module still decides.** The QR module (ADR-0006) checks both kinds. Box scans count
  towards the same usage limits as product scans (ADR-0009 §12): per minute, per day, and
  failed attempts.
- **A lighter variant, not chosen:** one dealer code per carton instead of per box. It's easier
  for the factory but gives coarser stock data, and it's only worth it if two labels per box
  proves too much work.

## 2. A dealer approves each new electrician

**Sign-up:**
- The electrician fills in his details and verifies his email as now.
- One step is added: **"Your dealer"**. He types the dealer's ID (`DL-xxxx`) or scans the dealer's
  QR, and sees the shop name to confirm.
- The dealer must be active.

**Pending:**
- The account is created **pending**, and the request goes to that one dealer only.
- The dealer gets a notification, plus a **"New electricians"** list with Approve and Reject (with
  an optional reason).

**Approved:**
- The account becomes active and the electrician is notified.
- From then on he is a normal electrician: he can redeem at any dealer. Who approved him is kept
  for Pantan's reports.

**Rejected:**
- The electrician is notified, with the reason if one was given.
- He can send a request to a different dealer.

**Other rules:**
- **Nothing expires.** While pending, he can switch to a different dealer, which cancels the
  first request.
- **Request limits:** at most 3 dealer requests a day per electrician, and 50 pending requests
  per dealer.
- **The admin panel can override.** It lists pending electrician requests, and the admin can
  approve or reject one for an unresponsive dealer. Every such action is in the activity log.
- **Existing electricians** stay active and aren't affected.

## 3. Guest mode while pending

A pending electrician can log in and move around the app.

- **Open to him:**
  - the Products tab and catalogue
  - PDFs and brochures
  - offers and banners
  - FAQs, support
  - his profile details
  - settings and language
- **Locked:**
  - points and wallet
  - points history
  - scanning
  - redeeming
  - rewards
  - notifications about points
- **What a locked place shows:** a card reading **"Awaiting dealer approval"**, with the dealer's
  shop name, the request date, and "Change dealer".
  - Home shows the same card where the points card would be.
  - The Scan button opens it instead of the camera.
- **The server enforces the lock.** A pending account can only call the operations open to guests
  and its own request operations. Anything else gets `NOT_ACTIVE`, whatever the app shows.

## 4. Feature flags (if ADR-0012 is accepted)

Two more switches:
- `dealer_box_scanning`: off means box codes don't earn.
- `electrician_dealer_approval`: off means new electricians are active at once, as before this ADR.

## Consequences

- **Accepted cost: two labels per box.** The factory prints and applies two labels per box, one
  outside and one inside. Labels cost very little, and the database stores only scanned codes.
- **Accepted cost: more for Pantan to set up.** Every product needs dealer points as well as
  electrician points before box codes earn.
- **Remaining risk:** a dealer who approves fake electrician accounts and opens boxes could
  still collect the inside codes. Request limits, the admin's view of who approved whom, and
  per-dealer reports make that visible.
- **Accepted cost: harder sign-up.** An electrician whose dealer never responds stays a guest
  until he switches dealer or Pantan's admin approves him.
- **Accepted cost: dealers' points grow,** so distributors' claims and Pantan's payouts grow too.
- **Code changes needed:**
  - **The QR module** learns the box kind.
  - **The app:** a dealer box scanner, the dealer step in sign-up, the dealer's requests list,
    and guest mode.
  - **The admin panel:** dealer points, two-sheet printing, and pending electrician requests.
  - **The demo (mock) build** gets the same rules, so the demo matches the live app.

## Open questions

- Whether a dealer should also see which of "his" electricians are active, for his own records.
  Deferred.
