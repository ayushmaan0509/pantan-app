# ADR-0016: Push notifications for redemption requests (Firebase Cloud Messaging, free)

- **Status:** Accepted (2026-12-21, owner: "I need to add push app notifications for redemption
  requests… absolutely free for around 500 users a month")
- **Date:** 2026-12-21
- **Supersedes:** ADR-0014 §8 ("push notifications, proposed only"). This makes part of it real.
- **Unchanged:**
  - Clients call only `public.api`, and every new operation gets an `app.api_ops` row with limits.
  - The in-app live alerts (ADR-0014 §4) stay exactly as they are. Push is an extra channel, not
    a replacement.
  - Points move only as ADR-0014 §1 says. A notification never moves points.

## Decision

### Cost and services (₹0)

| Part | Service | Cost |
|---|---|---|
| Delivery to Android phones | Firebase Cloud Messaging (FCM) HTTP v1, Firebase project `pantan-rewards` on the no-card Spark plan | Free, unlimited |
| Sending | A Supabase Edge Function, `push`, called by the database | Within the free tier: about 2 calls per redemption |
| Receiving | `expo-notifications` in the app, plus `google-services.json` | Free |

- No Expo push service, no Expo account, no third-party push provider. The backend calls
  Google directly.
- The FCM service-account key lives only in the Supabase secret `FCM_SERVICE_ACCOUNT`. It is
  never in the app or the repo.
- **Android only.** There is no iOS build yet.

### Which events send a push

| Event (ADR-0014 §1) | Who gets it | Text (English) | Tap opens |
|---|---|---|---|
| A redemption is created (`HELD`) | The **receiver** (dealer, or distributor) | "⟨name⟩ wants to redeem ⟨N⟩ points (₹⟨N⟩). Open to give cash or decline." | The receiver's incoming request |
| The receiver taps Give cash (`CASH_GIVEN`) | The **redeemer** | "⟨shop⟩ is giving you ₹⟨N⟩. Slide to confirm once you have the cash." | The redeemer's lock screen |
| The receiver taps Decline (`RETURNED` / declined) | The **redeemer** | "⟨shop⟩ declined your request. Your ⟨N⟩ points are back." | Home |

No other event sends a push in this ADR.

### Tokens

- After sign-in, the app asks for notification permission once, with Android 13's system
  prompt. If the user allows it, the app registers its FCM device token with
  `register_push_token({ token })`.
  - The token is registered again on each app start, and again if it changes.
- On logout, the app calls `unregister_push_token({ token })`.
- **Storage:** `app.push_tokens (uid, token unique, created_at, last_seen_at)`.
  - A user has at most 5 tokens; the oldest is dropped.
  - A token belongs to one user at a time: registering it moves it.
- When FCM answers that a token is invalid (`UNREGISTERED`, or 404), the token is deleted.
- Paused or terminated users (ADR-0014 §3) get no pushes. Their tokens are deleted when they are
  terminated.

### Sending

- The redemption operations put a row in `app.push_outbox` in the same transaction.
- An `after insert` trigger calls the Edge Function `push` through `pg_net` straight away. The
  request carries a shared secret header, and the function refuses anything without it.
- The function sends to each of the recipient's tokens and records `sent_at` or `error`.
- **Push is best effort.** A failed push never fails or rolls back the operation that caused it.
  The in-app alert still shows.
- **Outbox clean-up:** rows older than 7 days are deleted by the daily clean-up job (ADR-0009
  §12).
- **Android notification channel:** `redemptions`, "Redemption requests", high importance, with
  sound.

### Limits (ADR-0009 §12)

- `register_push_token`: 10 per minute and 30 per day per user.
- `unregister_push_token`: 10 per minute and 30 per day per user.
- A user receives at most one push per redemption event. The number of redemptions is already
  limited by ADR-0014.

## Consequences

- The redeemer and the receiver learn about requests and answers even when the app is closed.
  This matters within the 15-minute answer window.
- A new APK is required. Older APKs simply get no pushes; everything else still works.
- Some Android brands (Xiaomi, Oppo, Vivo) delay notifications under aggressive battery
  saving. That's outside our control, and the in-app alert covers it once the app is open.
- Pantan owns the Firebase project `pantan-rewards`, created 2026-12-21 under Pantan's Google
  account.
