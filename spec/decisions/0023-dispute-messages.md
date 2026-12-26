# ADR-0023: Messages inside a cash dispute

- **Status:** Accepted (2026-12-23, owner: "in a dispute, whatever the app guys write isn't reaching
  the admin side, and whatever is written on the admin side isn't going to the app. If a dispute is
  there, a person should have a way to see what is happening inside the dispute.")
- **Date:** 2026-12-23
- **Extends:** ADR-0014 §1 (the cash handshake's `DISPUTED → RESOLVED_*` path) and ADR-0018 (push for
  cash events). Nothing in them is reversed.
- **Changes:**
  - **The admin's resolve note is now shown to both people.** Until now `admin_resolve_dispute`'s
    `note` was kept only in the activity log (ADR-0011). From now on it also goes into the dispute's
    messages, which both people read. The panel says so next to the field.
  - "I didn't get the cash" (ADR-0014 §1) gains an optional "What happened?" text, which becomes
    the dispute's first message.
- **Unchanged:**
  - Clients call only `public.api`. Every new operation has an `app.api_ops` row with limits, and
    every admin change is written to `app.admin_audit`.
  - Only the admin decides a dispute. A message never moves points or changes a redemption's state.
  - Old disputes (the pre-ADR-0014 path, raised by the receiver after a cancel) work the same way.

## Context

A dispute (`DISPUTED`) freezes the points until the admin decides. Until now nobody could say
anything inside it:

- the app's only dispute action, "I didn't get the cash", just changed the state;
- the admin's note on the decision stayed in the activity log, so the app never saw why.

The admin had to phone both people, and they couldn't see what the other had said or why Pantan
decided as it did.

## Decision

### 1. One thread per disputed redemption

Each redemption in a dispute has **one shared thread**, for both legs (electrician → dealer and
dealer → distributor). It's read by:

- the **redeemer** (the person cashing out);
- the **receiver** (the person who hands over the cash);
- the **admin**.

Every message has an author: `REDEEMER`, `RECEIVER` or `ADMIN`. The app shows the admin as
**"Pantan"** and never shows which admin wrote it; the panel shows the admin's email.

**Messages are text only.** A message is trimmed, may have line breaks (three or more in a row
become two) and is **1–500 characters** long.

### 2. Who can write, and when

| Redemption state | Redeemer and receiver | Admin |
|---|---|---|
| `DISPUTED` | Read and write | Read and write |
| `RESOLVED_RECEIVER` / `RESOLVED_REDEEMER` | **Read only.** The app says the dispute is closed. | Read and write |
| Anything else | No thread (empty, can't write) | Can't write |

- Each person can write at most **100 messages** in one thread (`LIMIT_REACHED`). The admin has no
  per-thread cap.
- The thread stays visible to both people after the decision.

### 3. The decision goes into the thread

When the admin resolves a dispute, the thread gets one **decision** message from Pantan. It says
who got the points, then the admin's note, if there is one:

> Decision: the 400 points went to ABC Electricals.
> We spoke to both of you; the shop's CCTV shows the cash being handed over.

> Decision: the 400 points went back to Nabil.

The decision sends no extra notification, because resolving already notifies and pushes both
people (ADR-0018 #9).

**Disputes resolved before this change get no decision message.** Their notes were written as
internal notes (the panel said "Saved in the activity log"), so they aren't published now.

### 4. "I didn't get the cash"

The confirm sheet gets an optional box, **"What happened? (optional)"** (at most 500 characters).

- If he fills it in, the text becomes the thread's first message, sent right after the dispute is
  raised.
- If sending it fails, the dispute still stands. The text is kept as a draft in the Messages box
  on the dispute screen, so he can send it again.

### 5. Notifications

| Written by | Who hears | In-app alert | Push |
|---|---|---|---|
| Admin (`ADMIN`, not the decision) | Both people | "Message from Pantan": "About ‹id›: ‹first 120 characters›" (blue, chat icon) | Yes, the same text |
| Redeemer or receiver | The other person | "New Message": "‹name› on ‹id›: ‹first 120 characters›" (chat icon) | No |

- Both open that person's dispute screen for the redemption: `RedeemDisputed` for the redeemer,
  `DealerReported` or `DistReported` for the receiver.
- The push uses ADR-0016's outbox with a new kind, `DISPUTE_MESSAGE`, and `data { kind,
  redemptionId, messageId, screen }`. As in ADR-0016 there's no push for a paused or closed person,
  or one with no device, and a failed push never fails the message.
- Apps released before this change already open the screen from a `DISPUTE_MESSAGE` push, because
  they open any known `screen` that comes with a `redemptionId`.

### 6. What the app shows

The redeemer's **RedeemDisputed** and the receiver's **DealerReported / DistReported** (both
open and resolved) get a **Messages** section under the timeline:

- **Bubbles:**
  - his own messages on the right, red;
  - the other person's on the left, grey, with their name;
  - Pantan's on the left, marked **"Pantan"**;
  - the decision as a highlighted card from Pantan.

  Each shows its time.
- **While `DISPUTED`:** a multi-line box (500 characters, with a counter) and **Send**. Above it, an
  empty thread says "Tell Pantan what happened. You, ‹the other person› and Pantan can all read
  this."
- **After the decision:** no box, just "This dispute is closed. Messages are read-only."
- **Refreshing:** every 20 seconds while the screen is open and the dispute is open, when the screen
  comes back into focus, and when a push arrives. Not while the app is in the background.

These are the screens every way in leads to: the pinned card on Rewards, History rows, the
receiver's Redemptions list, notifications and pushes. The receiver's request screen moves to
DealerReported / DistReported by itself once the redemption is disputed.

### 7. What the admin panel shows

- **Disputes list:**
  - a **Messages** column with the count and the last message's time;
  - a **"New reply"** badge when the last message is from the redeemer or receiver (that is,
    Pantan hasn't answered since).
- **Opening a dispute:**
  - the details as today;
  - the **thread**, chat-style, labelled Electrician / Dealer / Distributor (with the name) or
    Pantan (with the admin's email), each with its time;
  - a **reply box** (500 characters);
  - the decision as today.
- The note field's hint changes to: "Both people see this note in the dispute's messages."

### 8. Operations

App (redeemer or receiver of that redemption only; anyone else gets `NOT_FOUND`):

- `list_dispute_messages({ id })` returns the thread.
- `post_dispute_message({ id, body })` sends a message and returns the thread.

Admin:

- `admin_list_dispute_messages({ id })` returns the dispute row and its thread.
- `admin_post_dispute_message({ id, body })` sends a message and returns the same. It's audited.

`admin_resolve_dispute` keeps its arguments, checks and result. It now also writes the decision
message.

Shapes, errors and limits are in `supabase/CONTRACT-0023.md`.

## Consequences

- **The note is public now.** Admins must write the resolve note for both people to read. The
  panel's hint says so. Notes from before this change stay private (§3).
- **Each person sees the other's messages.** That's the point (one shared story), but it means a
  rude message reaches the other person. There's no moderation or deleting in this version. The
  admin can pause an account (ADR-0014 §3) if someone abuses it.
- **Polling cost:** with a dispute screen open, the app asks about every 20 seconds (3 a minute,
  well inside the 30/min limit). Disputes are rare, so this is negligible on the free plan.
- **Push tray grouping:** the Edge Function tags a notification with its `redemptionId`, so a new
  message from Pantan replaces the dispute's earlier push in the phone's tray instead of stacking.
  That's acceptable, and the in-app list keeps every alert.
- **No unread counts in the app.** The alert and push say there's a new message, and the thread
  shows the newest at the bottom. Read receipts may come later if Pantan asks.
- The admin's alarm (`admin_alerts_since`) doesn't count new replies. The Disputes list's
  "New reply" badge is where the admin sees them.
