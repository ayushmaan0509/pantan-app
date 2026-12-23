# Backend contract: ADR-0016 (push notifications for redemption requests)

What `supabase/migrations/20261221000025_push.sql` and the Edge Function `functions/push`
implement. Tests: `supabase/tests/push.test.ts`. Conventions are as in `CONTRACT-0014.md`.

Not deployed. The backend can go first: older APKs never register a token, so they never get a
push and cost nothing.

## 1. Operations (mobile)

| Op | Access, roles | Args → result | Limits |
|---|---|---|---|
| `register_push_token` | `guest`, any role | `{ token }` → `null` | 10/min, 30/day |
| `unregister_push_token` | `guest`, any role | `{ token }` → `null` | 10/min, 30/day |

- `token` is the native FCM device token (`getDevicePushTokenAsync().data`), not an Expo push
  token. 20–1,024 characters, no spaces; otherwise `VALIDATION` "Invalid device token."
  `{ field: 'token' }` (missing: "Missing token.", over-long: "Too long." `{ field, max }`).
- **Register** after sign-in, on every app start, and when the token changes. Registering a token
  he already has only refreshes `last_seen_at`. A token registered by someone else **moves** to
  him (one phone, another account). A user keeps at most **5** tokens; the least recently seen is
  dropped.
- **Unregister** on logout, before the session is cleared. Only his own token is deleted; an
  unknown one is ignored.
- Guests (awaiting approval) may call both, so the token is already there once approved. Paused
  and closed accounts get `UNAUTHENTICATED` like every signed-in operation; the app ignores errors
  from these two calls.

## 2. What sends a push

| Event | Recipient | title | body | `data` |
|---|---|---|---|---|
| `create_redemption` (→ `HELD`) | receiver | Cash Request | "⟨redeemer⟩ wants to redeem N points (₹X). Open to give cash or decline." | `{ kind: 'REDEMPTION_REQUEST', redemptionId, screen: 'DealerRequestDetail' \| 'DistRequestDetail' }` |
| `answer_redemption` `GIVE_CASH` (`HELD` → `CASH_GIVEN`) | redeemer | Cash Given | "⟨receiver⟩ is giving you ₹X. Slide to confirm once you have the cash." | `{ kind: 'CASH_GIVEN', redemptionId, screen: 'RedeemWaiting' \| 'DealerSettleWaiting' }` |
| `answer_redemption` `DECLINE` (`HELD` → `RETURNED`/`DECLINED`) | redeemer | Request Declined | "⟨receiver⟩ declined your request. Your N points are back." | `{ kind: 'REDEMPTION_DECLINED', redemptionId, screen: 'Home' }` |

- Names are `app.display_name` (shop name for dealers and distributors), amounts as in the
  in-app notifications (`₹1,200`, `1,200`). The first screen is E2D, the second D2S. `Home`
  means the role's home (the app's `openLink` already maps it).
- ~~Nothing else pushes~~: since ADR-0018 (migration 26) cancel, expiry, confirm, auto-complete,
  disputes, dispute resolution and claim pay/reject push too. See `CONTRACT-0018.md`. The in-app
  alerts and notifications are unchanged.
- One push per redemption, event and person (a repeated answer sends nothing).
- No outbox row is written for a recipient who is `BLOCKED` or `TERMINATED`, or who has no token.

## 3. Tables (private, `app` schema)

- `app.push_tokens (token pk, uid → profiles on delete cascade, created_at, last_seen_at)`.
  Closing an account (`TERMINATED`) deletes its tokens; pausing keeps them.
- `app.push_outbox (id, uid, event, redemption_id, title, body, data, created_at, claimed_at,
  sent_at, error)`, unique `(redemption_id, event, uid)`. `job_daily` deletes rows older than
  7 days.

Rows are written by triggers on `app.redemptions` (after insert as `HELD`; after `state`
changes `HELD → CASH_GIVEN` and `HELD → RETURNED` with `return_reason = 'DECLINED'`), in the
same transaction as the change. A failure there only loses the push (a warning), never the
operation.

## 4. Delivery

1. `after insert` on `app.push_outbox` → `app.push_dispatch()` (security definer) reads
   `push_function_url` and `push_hook_secret` from **Supabase Vault**
   (`vault.decrypted_secrets`) and calls `net.http_post(url, { ids: [id] }, headers:
   { x-push-secret })`. pg_net sends after the transaction commits. Without Vault, pg_net or
   either secret it does nothing; any error is a warning, never raised.
2. The Edge Function `push` (`verify_jwt = false`) refuses a request whose `x-push-secret` isn't
   `PUSH_HOOK_SECRET` (401, constant-time compare). It calls, as the service role:
   - `public.svc_push_claim(p_ids bigint[]) → [{ id, title, body, data, tokens }]`: at most 20
     ids; only rows not claimed yet and under an hour old; sets `claimed_at`, so a row is never
     sent twice. A recipient paused or closed since gets `error = 'RECIPIENT_NOT_ACTIVE'` and is
     left out.
   - `public.svc_push_result(p_id, p_sent, p_error, p_dead text[])`: `sent_at` when at least one
     device accepted it, `error` a one-line summary, and deletes `p_dead` tokens of that user.
   Both are executable by `service_role` only.
3. For each token it sends an FCM HTTP v1 message to
   `https://fcm.googleapis.com/v1/projects/<project_id>/messages:send`, with an OAuth token from
   `FCM_SERVICE_ACCOUNT` (RS256 JWT signed with WebCrypto, scope
   `https://www.googleapis.com/auth/firebase.messaging`, cached until a minute before it
   expires):

   ```json
   { "message": {
       "token": "…",
       "notification": { "title": "Cash Request", "body": "…" },
       "data": { "kind": "REDEMPTION_REQUEST", "redemptionId": "RD-12345", "screen": "DealerRequestDetail",
                 "body": "{\"kind\":…,\"redemptionId\":…,\"screen\":…}" },
       "android": { "priority": "HIGH", "ttl": "900s",
                    "notification": { "channel_id": "redemptions", "sound": "default", "tag": "RD-12345" } } } }
   ```

   `ttl` only for `REDEMPTION_REQUEST` (the 15-minute answer window). `data.body` is the same
   object as a JSON string: expo-notifications exposes it as `notification.request.content.data`
   whether the app was open or the system showed the notification. A 404 or `UNREGISTERED`
   deletes the token.

## 5. Deploy

Secrets and settings, none of them in the repo:

| Where | Name | Value |
|---|---|---|
| Edge Function secret | `FCM_SERVICE_ACCOUNT` | the Firebase service account JSON (already set) |
| Edge Function secret | `PUSH_HOOK_SECRET` | a long random string, e.g. `openssl rand -hex 32` |
| Vault secret | `push_hook_secret` | the same string as `PUSH_HOOK_SECRET` |
| Vault secret | `push_function_url` | `https://<project-ref>.supabase.co/functions/v1/push` |

Order:

1. `supabase db push --remote --yes` (migration 25; it enables `pg_net` where available. Check
   **Database → Extensions → pg_net** is on.)
2. `supabase secrets set PUSH_HOOK_SECRET=<secret>`
3. `supabase functions deploy push --use-api --yes` (`config.toml` turns its JWT check off.)
4. In the SQL editor:
   `select vault.create_secret('https://<project-ref>.supabase.co/functions/v1/push', 'push_function_url');`
   `select vault.create_secret('<secret>', 'push_hook_secret');`
   Until both exist, nothing is sent and nothing fails.
5. Ship the new APK (it registers tokens). Check with
   `select event, sent_at, error from app.push_outbox order by id desc limit 20;` and
   `select * from net._http_response order by id desc limit 20;`.
