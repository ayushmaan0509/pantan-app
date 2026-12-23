# ADR-0014: Cash handshake, distributor approves dealers, user pause/terminate, live alerts, and admin-panel feedback

- **Status:** Accepted (2026-12-17, owner: "final set of feedback, just accommodate it accordingly…
  fix things at your own level")
- **Date:** 2026-12-17
- **Source:**
  - Owner request, 2026-12-05: the cash handshake (the dealer answers yes or no; the
    electrician slides to confirm, "like Rapido/Uber cash").
  - Owner's 14-point feedback, 2026-12-17.
  - The timers in §1 are the defaults proposed on 2026-12-05. They are settings, so Pantan can
    change them.
- **Supersedes:**
  - **ADR-0008 / rule 17:** "the receiver never approves" and the 24-hour cancel-return path for
    new redemptions (§1).
  - **ADR-0008:** "dealers self-register" (they now need their distributor's approval, §2).
  - **ADR-0011:** "UTR required to mark a claim paid" (§6) and "void a QR batch" as a one-way
    action (§7).
- **Unchanged:**
  - Earning is instant; nobody approves a scan.
  - Points move only when the **redeemer** confirms, or the timer completes it after the
    receiver said he paid.
  - Clients call only `public.api`, and every new operation gets an `app.api_ops` row with limits.
  - Product-QR validation stays in the one QR module (ADR-0006).

## 1. Cash handshake (supersedes the "no receiver button" rule)

The same engine serves electrician → dealer and dealer → distributor. **Redeemer** means the
person cashing out points; **receiver** means the one handing over cash.

| State | How it gets there | Redeemer's phone | Receiver's phone |
|---|---|---|---|
| `HELD` (waiting for the receiver) | The redeemer scans the receiver's QR. The points go on hold. | **Lock screen:** "Waiting for ⟨shop⟩…", with **Cancel request** | Live alert plus a request card: **[✓ Give cash] [✗ Decline]** |
| `RETURNED` (declined) | The receiver taps Decline | "⟨shop⟩ declined." The points come back **at once** and the app unlocks. | Closed |
| `RETURNED` (cancelled) | The redeemer cancels while `HELD` | The points come back at once and the app unlocks | "Request cancelled" |
| `RETURNED` (expired) | No answer within `receiver_answer_minutes` (default **15**) | The points come back at once and the app unlocks | Closed |
| `CASH_GIVEN` | The receiver taps **Give cash** and then hands over the cash | **Lock screen:** "»» Slide: I received ₹X »»", plus "I didn't get the cash" | "Waiting for ⟨name⟩ to confirm…" |
| `COMPLETED` | The redeemer slides, or `auto_complete_hours` (default **2**) pass after `CASH_GIVEN` | Done; the app unlocks | "+X points received" |
| `DISPUTED` | The redeemer taps "I didn't get the cash" in `CASH_GIVEN` | The points are frozen and the app unlocks | Disputed. The admin resolves it, as today. |

- **Why this is safe.**
  - The receiver's **Give cash** never moves points by itself. Only the redeemer's slide does,
    or the timer.
  - So a dealer who taps Give cash without paying gains nothing except a dispute.
  - The redeemer can't cancel after `CASH_GIVEN`, so "take the cash, then cancel" is closed off.
- **The lock.**
  - While the redeemer has a `HELD` or `CASH_GIVEN` redemption, the app shows the lock screen over
    every tab and on every app open.
  - Its only exits are those listed above. Sign-out stays available in a small menu, so no one is
    trapped on a shared phone.
  - The server already allows only one open redemption per redeemer (`ACTIVE_EXISTS`).
- **Old rows.**
  - Redemptions already in `CANCELLED_RETURNING` or `DISPUTED` keep their old timers and paths
    until they finish.
  - Old-style `HELD` rows (created before this change) move to the 15-minute answer timer from
    deploy time.

## 2. The distributor approves each new dealer

This mirrors ADR-0013's dealer approval of electricians, one level up.

- **Sign-up.** The dealer already enters his distributor's ID at sign-up. With the
  `dealer_distributor_approval` flag on (the default), his account starts `PENDING_APPROVAL`. He
  is a **guest**:
  - He can browse products, PDFs and offers.
  - He can't scan box codes, receive cash requests, redeem, or approve electricians.
  - The server enforces all of this.
- **The distributor approves.** The distributor sees "New dealers (N)" in the app, with
  **Approve / Reject**. The admin can also approve or reject on the distributor's behalf, from
  the same requests page that serves electrician requests (now "Approval requests").
- **Flag.** `dealer_distributor_approval` sits in Feature switches. With it off, new dealers are
  active at once, as before.
- **Existing dealers** stay active.

## 3. Pause or terminate any user (admin)

Every user page in the admin panel gets **Pause** and **Terminate**. Both need a reason, and both
are written to `app.admin_audit`.

- **Pause** sets status `BLOCKED`.
  - Every operation is refused, and sign-in says "Your account is paused. Contact Pantan."
  - **Resume** sets the user back to `ACTIVE`, or `PENDING_APPROVAL` if he was still awaiting
    approval.
- **Terminate** sets the new status `TERMINATED`.
  - It is permanent: the panel can't undo it.
  - The admin confirms by typing the user's ID.
  - Points stay in the records but can never be used.
  - Sign-in says "This account has been closed."
- **Open items.** The panel warns when the user has an open redemption, claim or dispute.
  Those carry on under their own rules; the timers still run.

## 4. Live in-app alerts

- **The banner.** While the app is open, a banner slides in at the top of the screen whenever
  the user gets a new notification. Tapping it opens the item. Examples:
  - a cash request
  - "⟨dealer⟩ gave cash: slide to confirm"
  - a new electrician or dealer waiting for approval
  - a claim paid
- **How it updates.** The app asks the server for new notifications every **15 seconds** while
  it is in the foreground. That is one new operation, `get_alerts_since`, with its own limits.
  - It doesn't use Supabase Realtime, which would need table access beyond `public.api`.
- **The server writes notifications** for every event above, for the person who must act.
- **Push notifications** (alerts when the app is closed) aren't built. §8 proposes them.

## 5. Sign-up checks each step before moving on

- **Password.** The app's rule matches the server's: at least 8 characters, with at least one
  letter and one number.
  - A strength meter (Weak / OK / Strong) updates as the user types.
  - The user can't continue with a password the server would reject.
- **Duplicates.** Mobile number, username and email are checked with the server **on the
  details step**, before the code is sent. A taken value is shown on that field, not after the
  final Submit.
- **The code step.** The next step is reachable only by entering a correct code. Back from
  step 4 returns to the details step, never past the code.
- **The final Submit.** If the server still rejects something, the app shows the field and
  takes the user back to it.

## 6. Admin panel changes

- **"Public ID"** is labelled by role: Distributor ID, Dealer ID or Electrician ID.
- **Marking a claim paid.** The UTR field becomes **Notes (optional)**, up to 200 characters.
- **A success message after every admin action.**
- **An alarm for new requests.**
  - The panel checks every 20 seconds for new distributor claims, distributor applications,
    dealer/electrician approval requests and disputes.
  - Anything new raises a **pop-up**, a sound, a flashing tab title, and a browser notification
    if allowed.
  - The pop-up stays until it is dismissed or opened.
- **Filters.**
  - Users: by role and status.
  - A new **Transactions** page: every points movement, filtered by type (product scan, box
    scan, cash redemption, claim, dispute resolution), by role and by date.
- **Dealers under a distributor.** A distributor's page lists his dealers, and the Users list
  shows the count.

## 7. QR batches: an On/Off switch, and the label layout

- **The switch.** "Void" becomes a reversible **On/Off** switch per batch.
  - Off: its codes don't scan.
  - On: they scan again.
  - Codes already scanned stay scanned.
- **Each printed label** shows, top to bottom:
  1. the product code, e.g. **P-101**
  2. the QR
  3. **Electrician / 25 pts** (or **Dealer / 10 pts** on box labels)
  4. the code's ID, e.g. `PAN-7IG0-0000-0002`

## 8. Proposed, not built: push notifications

Alerts that reach a phone when the app is closed would use **Expo push notifications**, which are
free and go over Firebase Cloud Messaging on Android.

- The app registers its push token through one new `public.api` operation.
- A database trigger on `app.notifications` calls an Edge Function, which sends the push.
- Building this needs the owner's go-ahead and a Firebase project. It stays within the ₹0 plan.
