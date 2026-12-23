/**
 * Push notifications for redemption requests (ADR-0016): delivers app.push_outbox rows to the
 * recipient's Android devices through Firebase Cloud Messaging HTTP v1. Free: no Expo push
 * service, no third party; this function calls Google directly.
 *
 * Called only by the database (app.push_dispatch, through pg_net) right after an outbox row is
 * written:
 *   POST { ids: number[] }   header x-push-secret: <PUSH_HOOK_SECRET>
 *   → 200 { sent, failed }   | 401 without the secret | 400 for a bad body
 *
 * Environment:
 *   PUSH_HOOK_SECRET           the same value as the Vault secret `push_hook_secret`
 *   FCM_SERVICE_ACCOUNT        the Firebase service account's JSON key (project pantan-rewards)
 *   SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY   provided by Supabase
 *
 * Push is best effort: a row that fails is recorded (sent_at / error) and never retried; the
 * in-app alert still shows. Tokens FCM calls invalid (UNREGISTERED, or 404) are deleted.
 */
import { createClient } from 'jsr:@supabase/supabase-js@2';

const URL_ = Deno.env.get('SUPABASE_URL')!;
const SERVICE = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const HOOK_SECRET = Deno.env.get('PUSH_HOOK_SECRET') ?? '';
const FCM_SCOPE = 'https://www.googleapis.com/auth/firebase.messaging';
/** The app's Android channel (src/services/push.ts): "Redemption requests", high importance. */
const CHANNEL_ID = 'redemptions';

type ServiceAccount = { project_id: string; client_email: string; private_key: string; token_uri?: string };
type Claimed = { id: number; title: string; body: string; data: Record<string, unknown>; tokens: string[] };

const reply = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

/** Constant-time comparison of the shared secret. */
function sameSecret(given: string, expected: string): boolean {
  if (!expected) return false;
  const enc = new TextEncoder();
  const a = enc.encode(given);
  const b = enc.encode(expected);
  // Only the length can leak, and the secret is long and random.
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < b.length; i++) diff |= a[i] ^ b[i];
  return diff === 0;
}

// ------------------------------------------------------------------ Google OAuth (service account)

let account: ServiceAccount | null = null;
function serviceAccount(): ServiceAccount {
  if (!account) {
    const raw = Deno.env.get('FCM_SERVICE_ACCOUNT');
    if (!raw) throw new Error('FCM_SERVICE_ACCOUNT is not set');
    const parsed = JSON.parse(raw) as ServiceAccount;
    if (!parsed.project_id || !parsed.client_email || !parsed.private_key) throw new Error('FCM_SERVICE_ACCOUNT is incomplete');
    account = parsed;
  }
  return account;
}

const b64url = (bytes: Uint8Array): string => {
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
};
const b64urlJson = (v: unknown) => b64url(new TextEncoder().encode(JSON.stringify(v)));

/** The PKCS#8 private key from the service account's PEM. */
async function signingKey(pem: string): Promise<CryptoKey> {
  const body = pem
    .replace(/-----BEGIN PRIVATE KEY-----/, '')
    .replace(/-----END PRIVATE KEY-----/, '')
    .replace(/\\n/g, '')
    .replace(/\s+/g, '');
  const der = Uint8Array.from(atob(body), (c) => c.charCodeAt(0));
  return crypto.subtle.importKey('pkcs8', der, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['sign']);
}

/** An OAuth access token for FCM, cached until a minute before it expires. */
let cached: { token: string; expiresAt: number } | null = null;
async function accessToken(): Promise<string> {
  if (cached && Date.now() < cached.expiresAt - 60_000) return cached.token;
  const sa = serviceAccount();
  const tokenUri = sa.token_uri ?? 'https://oauth2.googleapis.com/token';
  const iat = Math.floor(Date.now() / 1000);
  const unsigned = `${b64urlJson({ alg: 'RS256', typ: 'JWT' })}.${b64urlJson({
    iss: sa.client_email,
    scope: FCM_SCOPE,
    aud: tokenUri,
    iat,
    exp: iat + 3600,
  })}`;
  const sig = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', await signingKey(sa.private_key), new TextEncoder().encode(unsigned));
  const res = await fetch(tokenUri, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion: `${unsigned}.${b64url(new Uint8Array(sig))}`,
    }),
  });
  if (!res.ok) throw new Error(`OAuth token request failed: ${res.status}`);
  const json = (await res.json()) as { access_token: string; expires_in?: number };
  cached = { token: json.access_token, expiresAt: Date.now() + (json.expires_in ?? 3600) * 1000 };
  return cached.token;
}

// ------------------------------------------------------------------ FCM HTTP v1

type SendResult = { ok: true } | { ok: false; dead: boolean; error: string };

/** Data values must be strings. `body` (a JSON string) is what expo-notifications reads as content.data. */
function dataPayload(data: Record<string, unknown>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(data)) if (v !== null && v !== undefined) out[k] = String(v);
  out.body = JSON.stringify(data);
  return out;
}

async function sendOne(token: string, row: Claimed, retried = false): Promise<SendResult> {
  const sa = serviceAccount();
  const res = await fetch(`https://fcm.googleapis.com/v1/projects/${sa.project_id}/messages:send`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${await accessToken()}` },
    body: JSON.stringify({
      message: {
        token,
        notification: { title: row.title, body: row.body },
        data: dataPayload(row.data),
        android: {
          priority: 'HIGH',
          // A request must be answered within 15 minutes: don't deliver it after that.
          ...(row.data.kind === 'REDEMPTION_REQUEST' ? { ttl: '900s' } : {}),
          // One notification per redemption on a phone: a newer one replaces it.
          notification: { channel_id: CHANNEL_ID, sound: 'default', tag: `${row.data.redemptionId ?? row.id}` },
        },
      },
    }),
  });
  if (res.ok) return { ok: true };
  const err = (await res.json().catch(() => null)) as
    | { error?: { status?: string; message?: string; details?: { errorCode?: string }[] } }
    | null;
  const fcmCode = err?.error?.details?.find((d) => d.errorCode)?.errorCode ?? err?.error?.status ?? `HTTP_${res.status}`;
  // The cached access token was refused: get a fresh one once.
  if (res.status === 401 && !retried) {
    cached = null;
    return sendOne(token, row, true);
  }
  return { ok: false, dead: res.status === 404 || fcmCode === 'UNREGISTERED', error: fcmCode };
}

// ------------------------------------------------------------------ the handler

Deno.serve(async (req) => {
  if (req.method !== 'POST') return reply({ error: 'Use POST.' }, 405);
  if (!sameSecret(req.headers.get('x-push-secret') ?? '', HOOK_SECRET)) return reply({ error: 'Unauthorized.' }, 401);
  const body = await req.json().catch(() => null);
  const ids = Array.isArray(body?.ids) ? body.ids.filter((x: unknown) => Number.isInteger(x)).slice(0, 20) : [];
  if (!ids.length) return reply({ error: 'Give ids.' }, 400);

  const service = createClient(URL_, SERVICE, { auth: { persistSession: false } });
  const { data: claimed, error } = await service.rpc('svc_push_claim', { p_ids: ids });
  if (error) return reply({ error: 'Database unavailable.' }, 502);

  let sent = 0;
  let failed = 0;
  for (const row of (claimed ?? []) as Claimed[]) {
    let ok = 0;
    const errors = new Set<string>();
    const dead: string[] = [];
    for (const token of row.tokens) {
      try {
        const r = await sendOne(token, row);
        if (r.ok) ok++;
        else {
          errors.add(r.error);
          if (r.dead) dead.push(token);
        }
      } catch (e) {
        errors.add(e instanceof Error ? e.message.slice(0, 120) : 'SEND_FAILED');
      }
    }
    if (!row.tokens.length) errors.add('NO_DEVICES');
    if (ok) sent++;
    else failed++;
    await service.rpc('svc_push_result', {
      p_id: row.id,
      p_sent: ok,
      p_error: errors.size ? [...errors].join(', ') : null,
      p_dead: dead,
    });
  }
  return reply({ sent, failed });
});
