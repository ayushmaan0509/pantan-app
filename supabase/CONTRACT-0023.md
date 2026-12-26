# Backend contract: ADR-0023 (messages inside a cash dispute)

What `supabase/migrations/20261223000031_dispute_messages.sql` implements. Conventions, access
values and error envelopes are as in `CONTRACT-0012-0013.md`. Tests:
`supabase/tests/dispute_messages.test.ts`.

**Table.** `app.dispute_messages` has one row per message on a redemption (E2D or D2S):

| Column | What it holds |
|---|---|
| `author` | `REDEEMER`, `RECEIVER` or `ADMIN` |
| `kind` | `MESSAGE` (someone wrote it) or `DECISION` (written by `admin_resolve_dispute`, `ADMIN` only) |
| `author_uid` | the person who wrote it; null for `ADMIN` |
| `admin_uid`, `admin_email` | the admin's account, for `ADMIN` rows only; shown in the panel, never in the app |
| `body` | the message text |
| `created_at` | when it was sent |

**Message text.** The `body` argument must be a string:

- `\r` is dropped;
- three or more line breaks in a row (blank lines with spaces count) become two;
- spaces, tabs and line breaks are trimmed from both ends;
- the result must be 1–500 characters.

Errors:

| `meta` | When | Message |
|---|---|---|
| `{ field: 'body' }` | missing, not a string, or blank after trimming | Write a message. |
| `{ field: 'body', max: 500 }` | over 500 characters | Use at most 500 characters. |

**Who can write.**

| State | Redeemer / receiver | Admin |
|---|---|---|
| `DISPUTED` | yes (100 messages each per thread) | yes |
| `RESOLVED_RECEIVER`, `RESOLVED_REDEEMER` | no: `INVALID_STATE` "This dispute is closed. Pantan has decided." · `{ state, reason: 'RESOLVED' }` | yes |
| anything else | no: `INVALID_STATE` "There's no dispute on this redemption." · `{ state }` | no (same error) |

Errors are checked in this order: `NOT_FOUND`, the state, the text, then the per-person cap
(`LIMIT_REACHED` "You've sent 100 messages on this dispute. Please call Pantan support." ·
`{ reason: 'DISPUTE_MESSAGES', limit: 100 }`).

**The decision.** `admin_resolve_dispute` keeps its arguments (`{ id, to, note? }`, note ≤ 300),
its checks and its result (`Redemption`). After the transition it writes one `DECISION` message.
⟨shop⟩ and ⟨name⟩ are `app.display_name`: the shop or business name for dealers and distributors.

- To the receiver: `Decision: the 400 points went to ⟨shop⟩.`
- Back to the redeemer: `Decision: the 400 points went back to ⟨name⟩.`

If there's a note, it follows on the next line, trimmed. The decision sends no alert or push of its
own, because `DISPUTE_RESOLVED` (CONTRACT-0018) already reaches both people. A resolve that fails
writes nothing.

**Notifications.**

| Event | To | Type · title | Body | Tone · icon | Push |
|---|---|---|---|---|---|
| The admin's message | redeemer and receiver | `DISPUTE_MESSAGE` · Message from Pantan | `About ‹id›: ‹snippet›` | blue · chat | yes |
| A person's message | the other person | `DISPUTE_MESSAGE` · New Message | `‹display name› on ‹id›: ‹snippet›` | ink · chat | no |

- **The snippet** is the message with every run of spaces and line breaks made one space. Past
  120 characters it's cut to 119, with trailing spaces removed, and ends with `…`.
- **`deepLink`** is `{ screen, params: { id } }`, where `screen` is the reader's dispute screen:
  - the redeemer: `RedeemDisputed` (E2D and D2S);
  - the receiver: `DealerReported` (E2D) or `DistReported` (D2S).

**Push.**

- **The outbox row:** `app.push_outbox` gains `dispute_message_id`, and a row refers to exactly one
  of `redemption_id`, `claim_id`, `gift_request_id` or `dispute_message_id`. Each person gets at
  most one row per message and event (`unique (dispute_message_id, event, uid)`).
- **The event** is `DISPUTE_MESSAGE`. The title and body are the alert's.
- **`data`:** `{ kind: 'DISPUTE_MESSAGE', redemptionId, messageId, screen }`.
- **What triggers it:** the trigger `pantan_push_on_dispute_message`, after an `ADMIN` `MESSAGE` is
  inserted. A decision doesn't trigger it.
- **As ADR-0016:** there's no row for a paused or closed person, or one with no device, and a
  failure only loses the push.

The Edge Function `push` is unchanged. It tags the tray notification with `redemptionId`, so a new
message replaces that redemption's earlier one in the tray.

## Mobile app

```ts
type DisputeAuthor = 'REDEEMER' | 'RECEIVER' | 'ADMIN';
type DisputeMessage = {
  id: string; author: DisputeAuthor;
  /** The caller wrote it. Never true for ADMIN. */
  mine: boolean;
  /** 'Pantan' for ADMIN; else the person's display name (the shop for dealers and distributors). */
  name: string;
  body: string; createdAt: ISODate;
  /** The admin's decision (who got the points, then the note). Left out otherwise. */
  decision?: true;
};
type DisputeThread = {
  redemptionId: string; state: RedemptionState;
  /** state === 'DISPUTED': the caller may post. */
  canPost: boolean;
  /** Oldest first; the newest 300. */
  messages: DisputeMessage[];
};
```

### `list_dispute_messages` — user · ELECTRICIAN, DEALER, DISTRIBUTOR · 30/min, 1500/day

Args: `{ id }` (case-insensitive). Returns `DisputeThread`.

- Only the redemption's redeemer or receiver may read it. For anyone else, or an unknown id, it's
  `NOT_FOUND` "Redemption not found.".
- A redemption that was never disputed has an empty thread with `canPost: false`.

### `post_dispute_message` — user · ELECTRICIAN, DEALER, DISTRIBUTOR · 10/min, 100/day

Args: `{ id, body }`. Returns the `DisputeThread` after the message. Errors are as above.

Neither operation is gated by a feature switch: like `report_cash_not_received`, they finish
something already started (ADR-0012 §4).

## Admin panel

Shapes are in `apps/admin-panel/src/api/types.ts`:

```ts
// DisputeRow gains:
messageCount: number;
lastMessageAt?: string;
lastMessageBy?: 'REDEEMER' | 'RECEIVER' | 'ADMIN';   // REDEEMER / RECEIVER → "New reply"

type DisputeMessage = {
  id: string; author: 'REDEEMER' | 'RECEIVER' | 'ADMIN'; kind: 'MESSAGE' | 'DECISION';
  body: string; createdAt: string;
  /** The person, for REDEEMER / RECEIVER; null for ADMIN. */
  by: Party | null;
  /** The admin who wrote it, for ADMIN; null otherwise. */
  adminEmail: string | null;
};
type DisputeThread = { dispute: DisputeRow; messages: DisputeMessage[] };   // oldest first, all
```

### `admin_list_dispute_messages` — admin · 60/min, 3000/day

Args: `{ id }`. Returns `DisputeThread` for any redemption. `NOT_FOUND` "Redemption not found.".

### `admin_post_dispute_message` — admin · 30/min, 500/day · audited

Args: `{ id, body }`. It works on a `DISPUTED` or `RESOLVED_*` redemption, and returns the
`DisputeThread` after the message.

- Both people get the alert and push above.
- The activity log keeps the arguments, so it has the text.

## Not changed

- `public.api`, the 16 KB argument cap and every other operation.
- `admin_alerts_since` doesn't count new replies. The Disputes list's "New reply" badge shows them.
- Resolved disputes from before this migration have no decision message, because their notes were
  written as private notes.
