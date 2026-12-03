/**
 * Test harness: a fresh PGlite (Postgres in WebAssembly) database with the bits of Supabase the
 * migrations rely on — the API roles, auth.users, auth.uid() and auth.jwt() — then every
 * migration in order. Calls go through public.api as the `anon` or `authenticated` role, exactly
 * as PostgREST would make them, so grants and limits are exercised for real.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { PGlite } from '@electric-sql/pglite';

const MIGRATIONS = join(import.meta.dirname, '..', 'migrations');

/** Supabase's own objects that the migrations expect to exist. */
const SUPABASE_STUB = `
  create role anon nologin;
  create role authenticated nologin;
  create role service_role nologin bypassrls;
  create schema auth;
  create table auth.users (
    id uuid primary key default gen_random_uuid(),
    email text,
    email_confirmed_at timestamptz,
    phone text,
    phone_confirmed_at timestamptz,
    raw_app_meta_data jsonb not null default '{}',
    created_at timestamptz not null default now()
  );
  create function auth.jwt() returns jsonb language sql stable as $$
    select nullif(current_setting('request.jwt.claims', true), '')::jsonb
  $$;
  create function auth.uid() returns uuid language sql stable as $$
    select (auth.jwt() ->> 'sub')::uuid
  $$;
  grant usage on schema auth to anon, authenticated;
  grant execute on function auth.uid(), auth.jwt() to anon, authenticated;

  create schema storage;
  create table storage.buckets (
    id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]
  );
  create table storage.objects (
    id uuid primary key default gen_random_uuid(),
    bucket_id text references storage.buckets (id),
    name text not null,
    metadata jsonb,
    created_at timestamptz not null default now()
  );
  alter table storage.objects enable row level security;
  grant usage on schema storage to anon, authenticated;
  grant select, insert, update, delete on storage.objects to anon, authenticated;
`;

export const migrationFiles = () =>
  readdirSync(MIGRATIONS)
    .filter((f) => f.endsWith('.sql'))
    .sort()
    .map((f) => ({ name: f, sql: readFileSync(join(MIGRATIONS, f), 'utf8') }));

export type Role = 'ELECTRICIAN' | 'DEALER' | 'DISTRIBUTOR';

export interface ApiResult<T = any> {
  data?: T;
  error?: { code: string; message: string; meta?: any };
}

export interface Caller {
  /** The auth user id, or undefined for an anonymous caller. */
  uid?: string;
  ip?: string;
  admin?: boolean;
  /** The JWT's `email` claim, which Supabase Auth sets for email accounts. */
  email?: string;
}

/** The JWT claims PostgREST would set for this caller ('' when anonymous). */
const claimsFor = (caller: Caller): string =>
  caller.uid
    ? JSON.stringify({
        sub: caller.uid,
        role: 'authenticated',
        ...(caller.email ? { email: caller.email } : {}),
        app_metadata: caller.admin ? { role: 'admin' } : {},
      })
    : '';

export class TestDb {
  readonly pg: PGlite;

  private constructor(pg: PGlite) {
    this.pg = pg;
  }

  /** A fresh database with every migration, or only those whose file names sort before `until`. */
  static async create(until?: string): Promise<TestDb> {
    const pg = new PGlite();
    await pg.exec(SUPABASE_STUB);
    const db = new TestDb(pg);
    await db.migrate((name) => until === undefined || name < until);
    return db;
  }

  /** Applies the migrations whose file names pass `which`, in order, as `supabase db push` would. */
  async migrate(which: (name: string) => boolean): Promise<void> {
    for (const m of migrationFiles()) {
      if (!which(m.name)) continue;
      try {
        await this.pg.exec(m.sql);
      } catch (e) {
        throw new Error(`Migration ${m.name} failed: ${(e as Error).message}`);
      }
    }
  }

  /** Runs SQL as the database owner (setup and inspection only). */
  async sql<T = any>(query: string, params: unknown[] = []): Promise<T[]> {
    return (await this.pg.query<T>(query, params)).rows;
  }

  /** Runs several statements as the database owner (no parameters). */
  async exec(script: string): Promise<void> {
    await this.pg.exec(script);
  }

  async one<T = any>(query: string, params: unknown[] = []): Promise<T> {
    const rows = await this.sql<T>(query, params);
    return rows[0];
  }

  /** The time app.clock() returns from now on. */
  async setClock(at: Date | string): Promise<void> {
    const iso = typeof at === 'string' ? at : at.toISOString();
    await this.pg.query(`select set_config('app.clock', $1, false)`, [iso]);
  }

  async advanceHours(hours: number): Promise<void> {
    const now = await this.one<{ t: Date }>(`select app.clock() as t`);
    await this.setClock(new Date(now.t.getTime() + hours * 3_600_000));
  }

  /** Calls public.api exactly as PostgREST would: as the API role, with the JWT claims set. */
  async api<T = any>(caller: Caller, op: string, args: unknown = {}): Promise<ApiResult<T>> {
    return this.pg.transaction(async (tx) => {
      await tx.query(`select set_config('request.jwt.claims', $1, true)`, [claimsFor(caller)]);
      await tx.query(`select set_config('request.headers', $1, true)`, [
        JSON.stringify({ 'x-forwarded-for': caller.ip ?? '203.0.113.7' }),
      ]);
      await tx.query(`set local role ${caller.uid ? 'authenticated' : 'anon'}`);
      const res = await tx.query<{ api: ApiResult<T> }>(`select public.api($1, $2::jsonb) as api`, [
        op,
        JSON.stringify(args),
      ]);
      return res.rows[0].api;
    });
  }

  /** Like api(), but throws on a business error and returns the data. */
  async ok<T = any>(caller: Caller, op: string, args: unknown = {}): Promise<T> {
    const r = await this.api<T>(caller, op, args);
    if (r.error) throw new Error(`${op} failed: ${r.error.code} ${r.error.message}`);
    return r.data as T;
  }

  /** Runs raw SQL as an API role, to prove what it can't reach. */
  async asRole(role: 'anon' | 'authenticated', query: string): Promise<unknown> {
    return this.pg.transaction(async (tx) => {
      await tx.query(`set local role ${role}`);
      return (await tx.query(query)).rows;
    });
  }

  /** Runs a query as the service role, as an Edge Function would. */
  async asService<T = any>(query: string, params: unknown[] = []): Promise<T[]> {
    return this.pg.transaction(async (tx) => {
      await tx.query(`set local role service_role`);
      return (await tx.query<T>(query, params)).rows;
    });
  }

  /** Tries a Storage upload (an insert into storage.objects) as a signed-in user. */
  async upload(uid: string, bucket: string, name: string): Promise<boolean> {
    try {
      await this.pg.transaction(async (tx) => {
        await tx.query(`select set_config('request.jwt.claims', $1, true)`, [JSON.stringify({ sub: uid })]);
        await tx.query(`set local role authenticated`);
        await tx.query(`insert into storage.objects (bucket_id, name) values ($1, $2)`, [bucket, name]);
      });
      return true;
    } catch (e) {
      if (/row-level security/.test((e as Error).message)) return false;
      throw e;
    }
  }

  /**
   * Tries a Storage write as a signed-in caller (admins included), as Storage would check it:
   * 'insert' uploads a file of `size` bytes; 'update' and 'delete' return false when no row was
   * allowed (row-level security hides it).
   */
  async storageWrite(caller: Caller, action: 'insert' | 'update' | 'delete', bucket: string, name: string, size = 1000): Promise<boolean> {
    try {
      return await this.pg.transaction(async (tx) => {
        await tx.query(`select set_config('request.jwt.claims', $1, true)`, [claimsFor(caller)]);
        await tx.query(`set local role authenticated`);
        const meta = JSON.stringify({ size });
        const res =
          action === 'insert'
            ? await tx.query(`insert into storage.objects (bucket_id, name, metadata) values ($1, $2, $3::jsonb)`, [bucket, name, meta])
            : action === 'update'
              ? await tx.query(`update storage.objects set metadata = $3::jsonb where bucket_id = $1 and name = $2`, [bucket, name, meta])
              : await tx.query(`delete from storage.objects where bucket_id = $1 and name = $2`, [bucket, name]);
        return (res.affectedRows ?? 0) > 0;
      });
    } catch (e) {
      if (/row-level security/.test((e as Error).message)) return false;
      throw e;
    }
  }

  /** The Storage objects ("bucket/name") a signed-in caller can read, as Storage would check. */
  async readableObjects(caller: Caller): Promise<string[]> {
    return this.pg.transaction(async (tx) => {
      await tx.query(`select set_config('request.jwt.claims', $1, true)`, [claimsFor(caller)]);
      await tx.query(`set local role authenticated`);
      const res = await tx.query<{ o: string }>(`select bucket_id || '/' || name as o from storage.objects order by 1`);
      return res.rows.map((r) => r.o);
    });
  }

  // ------------------------------------------------------------ fixtures

  /** An auth user who verified their email (what Supabase Auth leaves after the OTP step). */
  async authUser(email: string, opts: { confirmed?: boolean; admin?: boolean } = {}): Promise<string> {
    const row = await this.one<{ id: string }>(
      `insert into auth.users (email, email_confirmed_at, raw_app_meta_data)
       values ($1, case when $2 then now() end, $3::jsonb) returning id`,
      [email, opts.confirmed ?? true, JSON.stringify(opts.admin ? { role: 'admin' } : {})],
    );
    return row.id;
  }

  /** A registered, active user with a wallet, inserted directly (like the mock's seed). */
  async user(
    role: Role,
    p: {
      publicId: string;
      username: string;
      name?: string;
      business?: string;
      mobile?: string;
      linkedTo?: string;
      available?: number;
      city?: string;
      status?: string;
    },
  ): Promise<string> {
    const uid = await this.authUser(`${p.username}@example.com`);
    await this.sql(
      `insert into app.profiles (uid, role, status, public_id, name, business_name, username, email,
                                 mobile, city, linked_distributor_uid, taking_redemptions)
       values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)`,
      [
        uid,
        role,
        p.status ?? 'ACTIVE',
        p.publicId,
        p.name ?? p.username,
        p.business ?? null,
        p.username,
        `${p.username}@example.com`,
        p.mobile ?? `9${String(Math.floor(Math.random() * 1e9)).padStart(9, '0')}`,
        p.city ?? 'Kolkata',
        p.linkedTo ?? null,
        role === 'ELECTRICIAN' ? null : true,
      ],
    );
    await this.sql(`insert into app.wallets (uid, available) values ($1, $2)`, [uid, p.available ?? 0]);
    return uid;
  }

  /**
   * A small catalogue (ADR-0010): switches earn 25 by their group's default, the MCB earns 60
   * by its own points, and the plate has no points set, so it doesn't earn.
   */
  async catalogue(): Promise<void> {
    await this.exec(`
      insert into app.product_groups (id, name, kind, sort_order, default_points) values
        ('switches', 'Switches', 'switch', 1, 25),
        ('mcbs', 'MCBs', 'mcb', 2, null),
        ('plates', 'Plates', 'switch', 3, null);
      insert into app.skus (id, qr_no, group_id, series, name, full_name, description, points, sort_order) values
        ('P-101', 1, 'switches', 'Regular', '6A 1-Way Switch', 'Pantan Regular Series 1-Module Switch (White)', 'A switch.', null, 1),
        ('P-1106', 2, 'mcbs', 'SP MCB', 'SP 32A Mini Modular', 'Pantan 1-Module 32A MCB', 'An MCB.', 60, 1),
        ('P-701', 3, 'plates', 'Silvera', '1M Plate Silverline', 'Pantan 1-Module Plate', 'A plate.', null, 1);
    `);
  }

  /** Issues a batch of real, signed codes for a product, as the admin portal would. */
  async codes(productId: string, count: number): Promise<string[]> {
    const r = await this.one<{ b: { codes: string[] } }>(`select qr.issue_batch($1, $2, 'test') as b`, [productId, count]);
    return r.b.codes;
  }

  /** Like codes(), but returns both kinds (ADR-0013): product codes and the matching box codes. */
  async batch(productId: string, count: number): Promise<{ codes: string[]; boxCodes: string[] }> {
    const r = await this.one<{ b: { codes: string[]; boxCodes: string[] } }>(`select qr.issue_batch($1, $2, 'test') as b`, [productId, count]);
    return { codes: r.b.codes, boxCodes: r.b.boxCodes };
  }

  /** Gives a user points with a matching ledger row, so the ledger invariant still holds. */
  async grant(uid: string, points: number): Promise<void> {
    await this.sql(
      `insert into app.ledger (id, uid, type, points, title, subtitle, status, icon, created_at)
       values ('led_grant_' || gen_random_uuid(), $1, 'SCAN_CREDIT', $2, 'Product Reward', 'Seed',
               'credited', 'earn', app.clock() - interval '30 days')`,
      [uid, points],
    );
    await this.sql(
      `update app.wallets set available = available + $2, lifetime_earned = lifetime_earned + $2 where uid = $1`,
      [uid, points],
    );
  }

  async wallet(uid: string) {
    return this.one<{ available: number; on_hold: number; frozen: number; in_claims: number; lifetime_earned: number }>(
      `select available::int, on_hold::int, frozen::int, in_claims::int, lifetime_earned::int
       from app.wallets where uid = $1`,
      [uid],
    );
  }

  /**
   * The mock's ledger invariant (rules.ts): for every user, the balance-counting ledger rows
   * (not struck, not a receiver's REDEEM_CANCELLED memo) sum to wallet.available.
   */
  async ledgerMismatches(): Promise<unknown[]> {
    return this.sql(`
      select w.uid, w.available, coalesce(sum(l.points) filter (
               where not l.struck and l.type <> 'REDEEM_CANCELLED'), 0) as ledger
      from app.wallets w left join app.ledger l on l.uid = w.uid
      group by w.uid, w.available
      having w.available <> coalesce(sum(l.points) filter (
               where not l.struck and l.type <> 'REDEEM_CANCELLED'), 0)`);
  }

  async close(): Promise<void> {
    await this.pg.close();
  }
}
