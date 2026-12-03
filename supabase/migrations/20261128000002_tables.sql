-- Pantan Rewards backend: tables (build spec §11.2, ADR-0009).
--
-- Every text column has a maximum length and every list is bounded (ADR-0009 §12). Rules that
-- can be a constraint are one: balances can't go negative, and a redeemer can have at most one
-- HELD redemption.

-- ================================================================ people

create table app.profiles (
  uid                    uuid primary key references auth.users (id) on delete cascade,
  role                   text not null check (role in ('ELECTRICIAN', 'DEALER', 'DISTRIBUTOR')),
  status                 text not null default 'ACTIVE'
                           check (status in ('ACTIVE', 'PENDING_APPROVAL', 'BLOCKED')),
  -- PAN-10245 / DL-2231 / DS-0417, or the AP- application ID while a distributor is pending.
  public_id              text not null unique check (length(public_id) <= 12),
  -- Person's name (electrician, dealer owner, distributor contact).
  name                   text not null check (length(name) between 1 and 80),
  -- Dealer shop / distributor company.
  business_name          text check (length(business_name) <= 100),
  username               text not null unique check (username ~ '^[a-z0-9._]{3,20}$'),
  email                  text check (length(email) <= 254),
  -- 10 digits, no +91. Unverified (null) until mobile OTP ships (ADR-0009 §5–6).
  mobile                 text not null unique check (mobile ~ '^[6-9]\d{9}$'),
  mobile_verified_at     timestamptz,
  city                   text not null default '' check (length(city) <= 60),
  state                  text not null default '' check (length(state) <= 60),
  pincode                text not null default '' check (pincode ~ '^(\d{6})?$'),
  address                text check (length(address) <= 200),
  -- Dealer: "Burrabazar, Kolkata".
  locality               text check (length(locality) <= 100),
  gstin                  text check (gstin ~ '^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$'),
  service_areas          text[] check (cardinality(service_areas) <= 20),
  language               text not null default 'en' check (language in ('en', 'bn', 'hi')),
  -- Storage path of the profile photo, not a URL.
  photo_path             text check (length(photo_path) <= 300),
  linked_distributor_uid uuid references app.profiles (uid),
  taking_redemptions     boolean,
  bank_last4             text check (bank_last4 ~ '^\d{4}$'),
  issued_at              timestamptz,
  application_id         text check (length(application_id) <= 12),
  created_at             timestamptz not null default now()
);

create unique index profiles_email_key on app.profiles (lower(email)) where email is not null;

create table app.distributor_applications (
  id             text primary key,                       -- AP-xxxxx
  uid            uuid not null unique references app.profiles (uid) on delete cascade,
  status         text not null default 'PENDING' check (status in ('PENDING', 'APPROVED', 'REJECTED')),
  submitted_at   timestamptz not null,
  reviewed_by    text,
  reviewed_at    timestamptz,
  distributor_id text
);

-- ================================================================ points

create table app.wallets (
  uid             uuid primary key references app.profiles (uid) on delete cascade,
  available       bigint not null default 0 check (available >= 0),
  on_hold         bigint not null default 0 check (on_hold >= 0),
  frozen          bigint not null default 0 check (frozen >= 0),
  in_claims       bigint not null default 0 check (in_claims >= 0),
  lifetime_earned bigint not null default 0 check (lifetime_earned >= 0),
  updated_at      timestamptz not null default now()
);

-- One row per event as each party sees it. Redemption and claim rows are rewritten as their
-- state changes (rules.ts syncRedemptionLedger / syncClaimLedger).
create table app.ledger (
  id         text primary key,
  uid        uuid not null references app.profiles (uid) on delete cascade,
  type       text not null check (type in ('SCAN_CREDIT', 'BONUS', 'REDEEM_DEBIT', 'REDEEM_CREDIT',
                                           'RETURN', 'CLAIM_DEBIT', 'CLAIM_RETURN', 'REDEEM_CANCELLED')),
  points     bigint not null,
  title      text not null,
  subtitle   text not null,
  status     text not null,
  struck     boolean not null default false,
  icon       text not null check (icon in ('earn', 'redeem', 'claim')),
  ref_type   text check (ref_type in ('QR', 'REDEMPTION', 'CLAIM', 'OFFER')),
  ref_id     text,
  created_at timestamptz not null
);

create index ledger_by_user on app.ledger (uid, created_at desc, id desc);

-- ================================================================ catalogue and offers

-- Pantan's product groups (ADR-0010): Switches, Plates, MCB & RCCB… Points are set by Pantan
-- from the admin portal: each group's default, overridable per product. Null = not set yet,
-- and a product with no points doesn't earn.
create table app.product_groups (
  id             text primary key check (id ~ '^[a-z-]{2,30}$'),
  name           text not null check (length(name) <= 60),
  -- One of the app's six product illustrations.
  kind           text not null check (kind in ('switch', 'socket', 'mcb', 'wire', 'fan', 'acc')),
  sort_order     integer not null,
  default_points integer check (default_points >= 0),
  keywords       text[] not null default '{}',
  -- The group's PDF catalogue, once Pantan uploads one.
  doc_id         text,
  pdf_pages      integer,
  pdf_size_mb    numeric,
  updated_at     timestamptz not null default now()
);

create table app.skus (
  id              text primary key check (id ~ '^P-\d{3,4}[A-Z]?$'),   -- the model number: "P-101"
  -- Number encoded in this product's QR codes (ADR-0010 §3). Never reused or changed.
  qr_no           integer not null unique check (qr_no between 0 and 1023),
  group_id        text not null references app.product_groups (id),
  series          text check (length(series) <= 40),                    -- "Regular", "Slimlux White"
  name            text not null check (length(name) <= 80),             -- "6A 1-Way Switch"
  full_name       text not null check (length(full_name) <= 200),
  description     text not null default '' check (length(description) <= 2000),
  -- Override of the group's points. Null = use the group's.
  points          integer check (points >= 0),
  mrp             integer check (mrp >= 0),
  -- False takes a product out of the rewards programme whatever its points.
  earns_points    boolean not null default true,
  specs           jsonb not null default '[]',
  brochure_doc_id text,
  brochure_title  text,
  brochure_pages  integer,
  active          boolean not null default true,
  sort_order      integer not null default 0
);

create index skus_by_group on app.skus (group_id, sort_order);

create table app.offers (
  id                  text primary key,
  type                text not null check (type in ('MULTIPLIER', 'CAMPAIGN', 'ANNOUNCEMENT', 'NEW_PRODUCT')),
  sort_order          integer not null default 0,
  title               text not null,
  subtitle            text not null default '',
  date_text           text not null default '',
  starts_at           timestamptz,
  ends_at             timestamptz,
  -- MULTIPLIER and CAMPAIGN: categories that count. Null = every eligible product.
  eligible_categories text[],
  multiplier          numeric check (multiplier > 0),
  label               text,
  goal                integer check (goal > 0),
  bonus               integer check (bonus > 0),
  bonus_title         text,
  card                jsonb,
  kind                text,
  is_new              boolean,
  link                jsonb,
  link_label          text,
  detail              jsonb
);

create table app.campaign_progress (
  offer_id       text not null references app.offers (id) on delete cascade,
  uid            uuid not null references app.profiles (uid) on delete cascade,
  count          integer not null default 0,
  bonus_credited boolean not null default false,
  primary key (offer_id, uid)
);

create table app.banners (
  id            text primary key,
  sort_order    integer not null,
  offer_id      text references app.offers (id),
  hero_subtitle text,
  data          jsonb not null                -- the Banner fields except endsAt
);

-- Categories, documents, brochures, downloads, FAQs and content blocks: read-only JSON
-- documents in the app's shapes, managed by the admin portal.
create table app.content (
  kind       text not null check (kind in ('category', 'document', 'brochure', 'download', 'faq', 'block')),
  id         text not null,
  sort_order integer not null default 0,
  data       jsonb not null,
  primary key (kind, id)
);

-- ================================================================ redemptions and claims

create table app.redemptions (
  id               text primary key,          -- RD-20930 (E2D) or ST-5521 (D2S)
  kind             text not null check (kind in ('E2D', 'D2S')),
  redeemer_uid     uuid not null references app.profiles (uid),
  receiver_uid     uuid not null references app.profiles (uid),
  points           bigint not null check (points > 0),
  state            text not null check (state in ('HELD', 'COMPLETED', 'CANCELLED_RETURNING', 'RETURNED',
                                                  'DISPUTED', 'RESOLVED_RECEIVER', 'RESOLVED_REDEEMER')),
  created_at       timestamptz not null,
  auto_complete_at timestamptz not null,
  completed_at     timestamptz,
  completed_by     text check (completed_by in ('REDEEMER', 'AUTO')),
  cancelled_at     timestamptz,
  return_at        timestamptz,
  report_deadline  timestamptz,
  reported_at      timestamptz,
  resolved_at      timestamptz,
  resolution       text check (resolution in ('RECEIVER', 'REDEEMER')),
  check (redeemer_uid <> receiver_uid)
);

-- The one-active rule (build spec §10.2), safe against two requests racing.
create unique index redemptions_one_held on app.redemptions (redeemer_uid) where state = 'HELD';
create index redemptions_by_redeemer on app.redemptions (redeemer_uid, created_at desc);
create index redemptions_by_receiver on app.redemptions (receiver_uid, created_at desc);
create index redemptions_auto_complete on app.redemptions (auto_complete_at) where state = 'HELD';
create index redemptions_return on app.redemptions (return_at) where state = 'CANCELLED_RETURNING';

create table app.claims (
  id               text primary key,          -- CL-0937
  distributor_uid  uuid not null references app.profiles (uid),
  points           bigint not null check (points > 0),
  invoice_name     text check (length(invoice_name) <= 120),
  invoice_mime     text check (length(invoice_mime) <= 80),
  invoice_path     text check (length(invoice_path) <= 300),
  status           text not null check (status in ('SUBMITTED', 'UNDER_REVIEW', 'APPROVED', 'PAID', 'REJECTED')),
  created_at       timestamptz not null,
  reviewed_at      timestamptz,
  paid_at          timestamptz,
  payment_ref      text check (length(payment_ref) <= 60),
  reject_reason    text check (length(reject_reason) <= 300)
);

create index claims_by_distributor on app.claims (distributor_uid, created_at desc);

-- Fraud flags (data only, build spec §10.2): reported cancellations per redeemer.
create table app.fraud_flags (
  uid              uuid primary key references app.profiles (uid) on delete cascade,
  reported_cancels integer not null default 0
);

-- ================================================================ notifications and support

create table app.notifications (
  id         uuid primary key default gen_random_uuid(),
  uid        uuid not null references app.profiles (uid) on delete cascade,
  type       text not null,
  title      text not null,
  body       text not null,
  tone       text not null check (tone in ('green', 'amber', 'red', 'ink', 'blue')),
  icon       text not null,
  deep_link  jsonb,
  read       boolean not null default false,
  created_at timestamptz not null
);

create index notifications_by_user on app.notifications (uid, created_at desc);

create table app.tickets (
  id         text primary key,                -- T-1234
  uid        uuid references app.profiles (uid) on delete set null,
  category   text not null check (length(category) between 1 and 60),
  text       text not null default '' check (length(text) <= 1000),
  photo_path text check (length(photo_path) <= 300),
  ref_id     text check (length(ref_id) <= 40),
  status     text not null default 'OPEN',
  created_at timestamptz not null,
  ip         text
);
