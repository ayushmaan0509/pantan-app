import './Dashboard.css';

import type { ReactNode } from 'react';
import { Link, useNavigate } from 'react-router-dom';

import { useData } from '@/api/hooks';
import { adminApi } from '@/api/ops';
import type { AuditRow, ClaimStatus, Dashboard, Role, UserStatus } from '@/api/types';
import { flagLabel } from '@/lib/flags';
import { dateTime, inr, label, num } from '@/lib/format';
import { Badge, Icon as BaseIcon, ErrorBanner, type IconName } from '@/ui';

/**
 * The dashboard: what's waiting for the office, where the points are, who has signed up, and
 * what admins did last.
 *
 * It reads admin_dashboard once and the first page of admin_list_audit once. Nothing polls,
 * because every request counts against usage limits (ADR-0009 §12). The numbers reload only
 * when the admin presses Refresh or acts somewhere.
 */

/** Claims Pantan still has to act on: everything except PAID and REJECTED. */
const OPEN_CLAIMS: ClaimStatus[] = ['SUBMITTED', 'UNDER_REVIEW', 'APPROVED'];

/** How many admin actions the "Recent admin activity" card shows. */
const RECENT = 5;

const IST = 'Asia/Kolkata';
const DAY_MS = 86_400_000;

// ------------------------------------------------------------------ page

export function DashboardPage() {
  const dash = useData(['admin_dashboard'], adminApi.dashboard);
  // Not the Activity page's key: that one caches a paged (infinite) query.
  const audit = useData(['admin_list_audit', 'recent'], () => adminApi.listAudit({}));
  const now = new Date();
  const d = dash.data;

  const refresh = () => {
    void dash.refetch();
    void audit.refetch();
  };

  return (
    <div className="dash">
      <Hero now={now} d={d} busy={dash.isFetching || audit.isFetching} onRefresh={refresh} />
      <div className="dash-alert">
        <ErrorBanner error={dash.error} onRetry={() => void dash.refetch()} />
      </div>
      {d ? <Overview d={d} /> : dash.isPending ? <OverviewSkeleton /> : null}
      <div className="dash-row">
        <RecentActivity
          rows={audit.data?.items.slice(0, RECENT)}
          error={audit.error}
          onRetry={() => void audit.refetch()}
          now={now}
        />
        <QuickActions />
      </div>
    </div>
  );
}

function Hero({ now, d, busy, onRefresh }: { now: Date; d: Dashboard | undefined; busy: boolean; onRefresh: () => void }) {
  const waiting = d ? d.applicationsPending + d.electricianRequestsPending + openClaims(d).count + d.disputesOpen : 0;
  return (
    <header className="dash-hero">
      <span className="dash-hero-mark" aria-hidden="true">
        <Icon name="electrician" />
      </span>
      <div>
        <p className="dash-eyebrow">Dashboard · Pantan Rewards</p>
        <h1 className="dash-hero-title">{greeting(now)}</h1>
        {d ? (
          <p className="dash-hero-summary">
            {waiting > 0
              ? `${num(waiting)} ${waiting === 1 ? 'item needs' : 'items need'} your attention.`
              : 'All clear. Nothing is waiting on you.'}
          </p>
        ) : null}
        <p className="dash-hero-meta">
          <span>{longDate(now)}</span>
          {d ? <span>Updated {asOf(d.generatedAt, now)}</span> : null}
        </p>
      </div>
      <button
        type="button"
        className={busy ? 'dash-refresh dash-refresh-busy' : 'dash-refresh'}
        onClick={onRefresh}
        disabled={busy}
        aria-busy={busy}
      >
        <Icon name="refresh" />
        Refresh
      </button>
    </header>
  );
}

// ------------------------------------------------------------------ numbers

function Overview({ d }: { d: Dashboard }) {
  const claims = openClaims(d);
  return (
    <>
      <Section title="Needs attention">
        <div className="dash-attention">
          <AttentionCard
            icon="application"
            title="Distributor applications"
            count={d.applicationsPending}
            detail="Waiting for approval"
            clear="No one is waiting"
            cta="Review applications"
            to="/applications"
          />
          <AttentionCard
            icon="electrician"
            title="Electrician requests"
            count={d.electricianRequestsPending}
            detail="Waiting for their dealer's approval"
            clear="No electrician is waiting"
            cta="View requests"
            to="/electrician-requests"
          />
          <AttentionCard
            icon="claim"
            title="Open claims"
            count={claims.count}
            detail={`${num(claims.points)} pts · ${inr(claims.points * d.pointValueInr)}`}
            clear="No claims to process"
            cta="Process claims"
            to="/claims"
          />
          <AttentionCard
            icon="dispute"
            title="Open disputes"
            count={d.disputesOpen}
            detail="Redemptions to settle"
            clear="No disputes open"
            cta="Settle disputes"
            to="/disputes"
          />
        </div>
      </Section>

      <div className="dash-row">
        <PointsCard d={d} />
        <ActivityCard d={d} />
      </div>

      <Section
        title="People"
        action={
          <Link to="/users" className="dash-more">
            View users <Icon name="arrow" />
          </Link>
        }
      >
        <div className="dash-people">
          {ROLES.map((r) => (
            <RoleCard key={r.role} d={d} {...r} />
          ))}
        </div>
      </Section>
    </>
  );
}

function AttentionCard({
  icon,
  title,
  count,
  detail,
  clear,
  cta,
  to,
}: {
  icon: IconName;
  title: string;
  count: number;
  detail: string;
  clear: string;
  cta: string;
  to: string;
}) {
  const navigate = useNavigate();
  const active = count > 0;
  return (
    <button
      type="button"
      className={`dash-card dash-attn ${active ? 'dash-attn-active' : 'dash-attn-clear'}`}
      onClick={() => navigate(to)}
    >
      <span className="dash-attn-top">
        <span className={`dash-tile dash-tile-lg ${active ? 'dash-tile-red' : 'dash-tile-green'}`}>
          <Icon name={icon} />
        </span>
        {active ? (
          <span className="dash-pill dash-pill-red">Needs action</span>
        ) : (
          <span className="dash-pill dash-pill-green">
            <Icon name="check" />
            All clear
          </span>
        )}
      </span>
      <span className="dash-attn-title">{title}</span>
      <span className="dash-attn-count">{num(count)}</span>
      <span className="dash-attn-detail">{active ? detail : clear}</span>
      <span className="dash-attn-cta">
        {cta}
        <Icon name="arrow" />
      </span>
    </button>
  );
}

type SplitKey = 'available' | 'onHold' | 'inClaims';

/** Where points sit now. Each key's colour is set in Dashboard.css (.dash-seg-*). */
const SPLIT: { key: SplitKey; name: string; note: string }[] = [
  { key: 'available', name: 'Available', note: 'In wallets, ready to redeem' },
  { key: 'onHold', name: 'On hold', note: 'In redemptions, waiting for cash' },
  { key: 'inClaims', name: 'In claims', note: 'Claimed by distributors from Pantan' },
];

type SplitRow = { key: SplitKey; name: string; note: string; value: number; tip: string };

function PointsCard({ d }: { d: Dashboard }) {
  const rupees = (points: number) => inr(points * d.pointValueInr);
  const total = SPLIT.reduce((sum, p) => sum + d.points[p.key], 0);
  const share = (v: number) => {
    if (total === 0) return '0%';
    const pct = (v / total) * 100;
    return v > 0 && pct < 1 ? '<1%' : `${Math.round(pct)}%`;
  };
  const rows: SplitRow[] = SPLIT.map((p) => {
    const value = d.points[p.key];
    return { ...p, value, tip: `${p.name}: ${num(value)} points, ${rupees(value)} (${share(value)})` };
  });

  return (
    <section className="dash-card">
      <div className="dash-card-head">
        <h2>Points</h2>
        <span className="dash-chip">1 point = {inr(d.pointValueInr)}</span>
      </div>
      <div className="dash-figures">
        <Metric
          icon="trend"
          tone="green"
          label="Credited today"
          value={num(d.points.creditedToday)}
          hint={`Worth ${rupees(d.points.creditedToday)}`}
        />
        <Metric
          icon="wallet"
          tone="ink"
          label="Total credited"
          value={num(d.points.creditedTotal)}
          hint={`Worth ${rupees(d.points.creditedTotal)}, all time`}
        />
      </div>

      <div className="dash-split-head">
        <h3>Where points are now</h3>
        <span>
          {num(total)} pts · {rupees(total)}
        </span>
      </div>
      <SplitBar rows={rows} total={total} />
      <ul className="dash-split-list">
        {rows.map((r) => (
          <li key={r.key} title={r.tip}>
            <span className={`dash-swatch dash-seg-${r.key}`} />
            <span className="dash-split-name">
              <strong>{r.name}</strong>
              <small>{r.note}</small>
            </span>
            <span className="dash-split-pts">{num(r.value)} pts</span>
            <span className="dash-split-inr">{rupees(r.value)}</span>
            <span className="dash-split-share">{share(r.value)}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}

/**
 * A thin segmented bar: one whole split into its parts, widths proportional to the values, a
 * 2 px surface gap between parts. The list under it carries the names and figures.
 */
function SplitBar({ rows, total }: { rows: SplitRow[]; total: number }) {
  const segments: (SplitRow & { x: number; w: number })[] = [];
  let x = 0;
  for (const r of rows) {
    if (r.value <= 0) continue;
    const w = (r.value / total) * 100;
    segments.push({ ...r, x, w });
    x += w;
  }
  return (
    <div className="dash-split">
      <svg viewBox="0 0 100 10" preserveAspectRatio="none" role="img" aria-label={`Where points are now. ${rows.map((r) => r.tip).join('. ')}.`}>
        {segments.map((s) => (
          <rect key={s.key} className={`dash-seg-${s.key}`} x={s.x} y={0} width={s.w} height={10}>
            <title>{s.tip}</title>
          </rect>
        ))}
        {segments.slice(1).map((s) => (
          <line key={s.key} className="dash-split-gap" x1={s.x} x2={s.x} y1={0} y2={10} vectorEffect="non-scaling-stroke" />
        ))}
      </svg>
    </div>
  );
}

function ActivityCard({ d }: { d: Dashboard }) {
  const held = d.redemptionsHeld;
  return (
    <section className="dash-card dash-card-fill">
      <div className="dash-card-head">
        <h2>Activity</h2>
      </div>
      <div className="dash-metrics">
        <Metric
          icon="hold"
          tone="amber"
          label="Redemptions on hold"
          value={num(held.count)}
          hint={`${num(held.points)} pts · ${inr(held.points * d.pointValueInr)} waiting for cash`}
        />
        <Metric
          icon="scan"
          tone="blue"
          label="Codes scanned today"
          value={num(d.codesUsedToday)}
          hint="Product and box codes since midnight"
        />
      </div>
    </section>
  );
}

function Metric({ icon, tone, label: name, value, hint }: { icon: IconName; tone: TileTone; label: string; value: string; hint: string }) {
  return (
    <div className="dash-metric">
      <span className={`dash-tile dash-tile-${tone}`}>
        <Icon name={icon} />
      </span>
      <div>
        <div className="dash-metric-label">{name}</div>
        <div className="dash-metric-value">{value}</div>
        <div className="dash-metric-hint">{hint}</div>
      </div>
    </div>
  );
}

const ROLES: { role: Role; name: string; icon: IconName; tone: TileTone }[] = [
  { role: 'ELECTRICIAN', name: 'Electricians', icon: 'electrician', tone: 'red' },
  { role: 'DEALER', name: 'Dealers', icon: 'dealer', tone: 'amber' },
  { role: 'DISTRIBUTOR', name: 'Distributors', icon: 'distributor', tone: 'blue' },
];

function RoleCard({ d, role, name, icon, tone }: { d: Dashboard; role: Role; name: string; icon: IconName; tone: TileTone }) {
  const count = (status: UserStatus) => d.users.find((u) => u.role === role && u.status === status)?.count ?? 0;
  const active = count('ACTIVE');
  const pending = count('PENDING_APPROVAL');
  const blocked = count('BLOCKED');
  return (
    <div className="dash-card">
      <div className="dash-role-head">
        <span className={`dash-tile dash-tile-${tone}`}>
          <Icon name={icon} />
        </span>
        <span className="dash-role-name">{name}</span>
      </div>
      <div className="dash-role-total">
        {num(active + pending + blocked)}
        <small>total</small>
      </div>
      <div className="dash-role-meta">
        <span className="dash-role-active">{num(active)} active</span>
        {pending > 0 ? (
          <Badge tone="amber">
            {num(pending)} {role === 'ELECTRICIAN' ? 'awaiting dealer' : 'pending'}
          </Badge>
        ) : null}
        {blocked > 0 ? <Badge tone="red">{num(blocked)} blocked</Badge> : null}
      </div>
    </div>
  );
}

// ------------------------------------------------------------------ admin activity and shortcuts

/** Plain names and icons for the admin operations; anything else falls back to label(op). */
const ACTIONS: { [op: string]: [text: string, icon: IconName] | undefined } = {
  admin_approve_distributor: ['Approved a distributor', 'application'],
  admin_reject_distributor: ['Rejected a distributor application', 'application'],
  admin_review_claim: ['Started reviewing a claim', 'claim'],
  admin_approve_claim: ['Approved a claim', 'claim'],
  admin_pay_claim: ['Paid a claim', 'claim'],
  admin_reject_claim: ['Rejected a claim', 'claim'],
  admin_resolve_dispute: ['Resolved a dispute', 'dispute'],
  admin_set_group_points: ['Set group points', 'points'],
  admin_update_product: ['Updated a product', 'points'],
  admin_create_product: ['Created a product', 'points'],
  admin_create_group: ['Created a product group', 'points'],
  admin_update_group: ['Updated a product group', 'points'],
  admin_reorder_groups: ['Reordered product groups', 'points'],
  admin_delete_group: ['Deleted a product group', 'points'],
  admin_generate_qr_batch: ['Generated QR codes', 'qr'],
  admin_get_qr_batch: ['Opened a QR print sheet', 'qr'],
  admin_void_qr_batch: ['Voided a QR batch', 'qr'],
  admin_set_flag: ['Changed a feature switch', 'activity'],
  admin_approve_electrician: ['Approved an electrician for a dealer', 'electrician'],
  admin_reject_electrician: ['Rejected an electrician for a dealer', 'electrician'],
  admin_save_banner: ['Saved a Home banner', 'image'],
  admin_delete_banner: ['Deleted a Home banner', 'image'],
  admin_reorder_banners: ['Reordered the Home banners', 'image'],
  admin_set_group_pdf: ['Uploaded a catalogue PDF', 'file'],
  admin_clear_group_pdf: ['Removed a catalogue PDF', 'file'],
  admin_save_brochure: ['Saved a brochure', 'file'],
  admin_delete_brochure: ['Deleted a brochure', 'file'],
};

function describe(op: string): [text: string, icon: IconName] {
  return ACTIONS[op] ?? [label(op), 'activity'];
}

/** The record an action was about, e.g. a claim or batch ID, in this order of preference. */
const REF_KEYS = ['id', 'applicationId', 'requestId', 'batchId', 'productId', 'categoryId', 'groupId', 'key'];

function reference(args: Record<string, unknown>): string | undefined {
  for (const key of REF_KEYS) {
    const v = args[key];
    if (key === 'key' && typeof v === 'string') return `${flagLabel(v)}: ${args.enabled === false ? 'off' : 'on'}`;
    if (key === 'groupId' && v === 'all') return 'All products';
    if (typeof v === 'string' || typeof v === 'number') return String(v);
  }
  return undefined;
}

function RecentActivity({ rows, error, onRetry, now }: { rows: AuditRow[] | undefined; error: unknown; onRetry: () => void; now: Date }) {
  return (
    <section className="dash-card dash-card-fill">
      <div className="dash-card-head">
        <h2>Recent admin activity</h2>
        <Link to="/activity" className="dash-more">
          View all <Icon name="arrow" />
        </Link>
      </div>
      <ErrorBanner error={error} onRetry={onRetry} />
      {rows ? (
        rows.length > 0 ? (
          <ul className="dash-feed">
            {rows.map((r) => {
              const [text, icon] = describe(r.op);
              const ref = reference(r.args ?? {});
              return (
                <li key={r.id} className="dash-feed-item">
                  <span className="dash-tile dash-tile-sm dash-tile-ink">
                    <Icon name={icon} />
                  </span>
                  <div className="dash-feed-main">
                    <div className="dash-feed-title">
                      {text}
                      {r.outcome === 'ok' ? null : <Badge tone="red">Failed · {label(r.outcome)}</Badge>}
                    </div>
                    <div className="dash-feed-sub">
                      {r.adminEmail}
                      {ref ? <span className="dash-mono"> · {ref}</span> : null}
                    </div>
                  </div>
                  <time className="dash-feed-time" dateTime={r.at}>
                    {when(r.at, now)}
                  </time>
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="dash-empty">No admin actions yet. They appear here as admins work in the panel.</p>
        )
      ) : error ? null : (
        <FeedSkeleton />
      )}
    </section>
  );
}

const QUICK: { to: string; icon: IconName; tone: TileTone; title: string; note: string }[] = [
  { to: '/qr-batches', icon: 'qr', tone: 'red', title: 'Generate QR codes', note: 'Product and box labels to print' },
  { to: '/applications', icon: 'application', tone: 'blue', title: 'Review applications', note: 'Approve new distributors' },
  { to: '/claims', icon: 'claim', tone: 'green', title: 'Process claims', note: 'Review and pay distributors' },
  { to: '/products', icon: 'points', tone: 'amber', title: 'Set points', note: 'For electricians and dealers' },
  { to: '/banners', icon: 'image', tone: 'blue', title: 'Change Home banners', note: 'Pictures in the app' },
];

function QuickActions() {
  const navigate = useNavigate();
  return (
    <section className="dash-card">
      <div className="dash-card-head">
        <h2>Quick actions</h2>
      </div>
      <div className="dash-quick">
        {QUICK.map((a) => (
          <button key={a.to} type="button" className="dash-quick-btn" onClick={() => navigate(a.to)}>
            <span className={`dash-tile dash-tile-${a.tone}`}>
              <Icon name={a.icon} />
            </span>
            <span className="dash-quick-text">
              <span className="dash-quick-title">{a.title}</span>
              <span className="dash-quick-note">{a.note}</span>
            </span>
            <Icon name="arrow" />
          </button>
        ))}
      </div>
    </section>
  );
}

// ------------------------------------------------------------------ layout pieces and loading

function Section({ title, action, children }: { title: string; action?: ReactNode; children: ReactNode }) {
  return (
    <section>
      <div className="dash-section-head">
        <h2>{title}</h2>
        {action}
      </div>
      {children}
    </section>
  );
}

const THREE = [0, 1, 2];
const FOUR = [0, 1, 2, 3];

function OverviewSkeleton() {
  return (
    <div className="dash-loading" aria-busy="true" aria-label="Loading the dashboard">
      <Section title="Needs attention">
        <div className="dash-attention">
          {FOUR.map((i) => (
            <div key={i} className="dash-skel dash-skel-attention" />
          ))}
        </div>
      </Section>
      <div className="dash-row">
        <div className="dash-skel dash-skel-panel" />
        <div className="dash-skel dash-skel-panel" />
      </div>
      <Section title="People">
        <div className="dash-people">
          {THREE.map((i) => (
            <div key={i} className="dash-skel dash-skel-role" />
          ))}
        </div>
      </Section>
    </div>
  );
}

function FeedSkeleton() {
  return (
    <ul className="dash-feed" aria-hidden="true">
      {Array.from({ length: RECENT }, (_, i) => (
        <li key={i} className="dash-feed-item">
          <span className="dash-skel dash-skel-tile" />
          <span className="dash-feed-main">
            <span className="dash-skel dash-skel-line" />
            <span className="dash-skel dash-skel-line dash-skel-short" />
          </span>
        </li>
      ))}
    </ul>
  );
}

// ------------------------------------------------------------------ helpers

function openClaims(d: Dashboard): { count: number; points: number } {
  return d.claims
    .filter((c) => OPEN_CLAIMS.includes(c.status))
    .reduce((sum, c) => ({ count: sum.count + c.count, points: sum.points + c.points }), { count: 0, points: 0 });
}

/** "Good morning", "Good afternoon" or "Good evening", by India time. */
function greeting(now: Date): string {
  const hour = Number(new Intl.DateTimeFormat('en-GB', { timeZone: IST, hour: 'numeric', hourCycle: 'h23' }).format(now));
  return hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening';
}

/** "Sunday, 29 November 2026" in India time. */
function longDate(d: Date): string {
  return d.toLocaleDateString('en-IN', { timeZone: IST, weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
}

/** "2026-11-29": the India-time calendar day, for comparing dates. */
function dayKey(d: Date): string {
  return d.toLocaleDateString('en-CA', { timeZone: IST });
}

/** "12:21 pm" in India time. */
function clock(d: Date): string {
  return d.toLocaleTimeString('en-IN', { timeZone: IST, hour: 'numeric', minute: '2-digit' });
}

/** The time alone if it was today, otherwise the date and time. */
function asOf(iso: string, now: Date): string {
  const d = new Date(iso);
  return dayKey(d) === dayKey(now) ? clock(d) : dateTime(iso);
}

/** "Today, 11:42 am", "Yesterday, 4:10 pm" or "27 Nov 2026, 3:05 pm". */
function when(iso: string, now: Date): string {
  const d = new Date(iso);
  const day = dayKey(d);
  if (day === dayKey(now)) return `Today, ${clock(d)}`;
  if (day === dayKey(new Date(now.getTime() - DAY_MS))) return `Yesterday, ${clock(d)}`;
  return dateTime(iso);
}

// ------------------------------------------------------------------ icons

type TileTone = 'red' | 'green' | 'amber' | 'blue' | 'ink';

/** The panel's icons, sized by Dashboard.css (.dash-icon). */
function Icon({ name }: { name: IconName }) {
  return <BaseIcon name={name} className="dash-icon" />;
}

