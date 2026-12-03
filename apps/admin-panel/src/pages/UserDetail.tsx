import type { ReactNode } from 'react';
import { Link, useParams } from 'react-router-dom';

import { ApiError } from '@/api/client';
import { useData } from '@/api/hooks';
import { adminApi } from '@/api/ops';
import type { ClaimStatus, ClaimSummary, LedgerRow, Party, RedemptionRow, RedemptionState, UserDetail } from '@/api/types';
import { date, dateTime, label, num } from '@/lib/format';
import { userStatus } from '@/lib/status';
import { Badge, Card, type Column, Details, ErrorBanner, Loading, Notice, PageHeader, Stat, Table, type Tone } from '@/ui';

/**
 * One user (ADR-0011): their details, wallet, recent points history, cash redemptions and, for
 * distributors, claims from Pantan. Read-only.
 */

/** Ledger rows carry the app's own lowercase statuses (supabase/migrations/*_core.sql). */
const LEDGER_STATUS: { [status: string]: [text: string, tone: Tone] | undefined } = {
  credited: ['Credited', 'green'],
  done: ['Done', 'green'],
  paid: ['Paid', 'green'],
  approved: ['Approved', 'blue'],
  pending: ['Pending', 'amber'],
  collecting: ['Collecting cash', 'amber'],
  returning: ['Returning', 'amber'],
  review: ['Under review', 'amber'],
  cancelled: ['Cancelled', 'neutral'],
  rejected: ['Rejected', 'red'],
};

const REDEMPTION_STATE: Record<RedemptionState, [text: string, tone: Tone]> = {
  HELD: ['On hold, waiting for cash', 'amber'],
  COMPLETED: ['Completed', 'green'],
  CANCELLED_RETURNING: ['Cancelled, points returning', 'amber'],
  RETURNED: ['Cancelled, points returned', 'neutral'],
  DISPUTED: ['Disputed', 'red'],
  RESOLVED_RECEIVER: ['Resolved: points to receiver', 'blue'],
  RESOLVED_REDEEMER: ['Resolved: points back to redeemer', 'blue'],
};

const CLAIM_TONE: Record<ClaimStatus, Tone> = {
  SUBMITTED: 'blue',
  UNDER_REVIEW: 'amber',
  APPROVED: 'blue',
  PAID: 'green',
  REJECTED: 'red',
};

/** "+120" or "−50", with Indian digit grouping. */
function signed(points: number): string {
  if (points > 0) return `+${num(points)}`;
  if (points < 0) return `−${num(-points)}`;
  return '0';
}

/** Struck ledger rows (cancelled, never counted) show their text crossed out. */
function strike(row: LedgerRow, content: ReactNode): ReactNode {
  return row.struck ? <s>{content}</s> : content;
}

function PartyLink({ party }: { party: Party }) {
  return (
    <>
      <Link to={`/users/${party.uid}`}>{party.businessName ?? party.name}</Link>{' '}
      <span className="mono muted">{party.publicId}</span>
    </>
  );
}

const LEDGER_COLUMNS: Column<LedgerRow>[] = [
  { header: 'Time', cell: (l) => strike(l, dateTime(l.createdAt)) },
  { header: 'What', cell: (l) => strike(l, l.title) },
  { header: 'Details', cell: (l) => strike(l, l.subtitle) },
  { header: 'Points', align: 'right', cell: (l) => strike(l, signed(l.points)) },
  {
    header: 'Status',
    cell: (l) => {
      const [text, tone] = LEDGER_STATUS[l.status] ?? [label(l.status), 'neutral'];
      return <Badge tone={tone}>{text}</Badge>;
    },
  },
];

const REDEMPTION_COLUMNS: Column<RedemptionRow>[] = [
  { header: 'ID', cell: (r) => <span className="mono">{r.id}</span> },
  { header: 'Date', cell: (r) => dateTime(r.createdAt) },
  { header: 'This user was', cell: (r) => (r.asRedeemer ? 'Redeemer (cashed out points)' : 'Receiver (gave cash)') },
  { header: 'Other person', cell: (r) => <PartyLink party={r.counterparty} /> },
  { header: 'Points', align: 'right', cell: (r) => num(r.points) },
  {
    header: 'State',
    cell: (r) => {
      const [text, tone] = REDEMPTION_STATE[r.state];
      return <Badge tone={tone}>{text}</Badge>;
    },
  },
];

const CLAIM_COLUMNS: Column<ClaimSummary>[] = [
  { header: 'ID', cell: (c) => <span className="mono">{c.id}</span> },
  { header: 'Submitted', cell: (c) => dateTime(c.createdAt) },
  { header: 'Points', align: 'right', cell: (c) => num(c.points) },
  { header: 'Status', cell: (c) => <Badge tone={CLAIM_TONE[c.status]}>{label(c.status)}</Badge> },
  { header: 'Paid on', cell: (c) => date(c.paidAt) },
  { header: 'Payment ref (UTR)', cell: (c) => (c.paymentRef ? <span className="mono">{c.paymentRef}</span> : '—') },
];

const backLink = (
  <Link to="/users" className="btn btn-secondary">
    ← Back to users
  </Link>
);

export function UserDetailPage() {
  const { uid = '' } = useParams();
  const q = useData(['admin_get_user', { uid }], () => adminApi.getUser({ uid }));

  if (q.isPending) return <Loading />;
  if (q.isError) {
    if (q.error instanceof ApiError && q.error.code === 'NOT_FOUND') {
      return <PageHeader title="No such user" subtitle="This person isn't in the app. The link may be wrong." actions={backLink} />;
    }
    return (
      <>
        <PageHeader title="User" actions={backLink} />
        <ErrorBanner error={q.error} onRetry={() => void q.refetch()} />
      </>
    );
  }
  return <UserView detail={q.data} />;
}

function UserView({ detail }: { detail: UserDetail }) {
  const { user: u, ledger, redemptions, claims, scans } = detail;

  const rows: [string, ReactNode][] = [
    ['Public ID', <span className="mono">{u.publicId}</span>],
    ['Username', u.username],
    [
      'Mobile',
      <>
        {u.mobile} <Badge tone={u.mobileVerified ? 'green' : 'amber'}>{u.mobileVerified ? 'Verified' : 'Not verified'}</Badge>
      </>,
    ],
    ['Email', u.email],
    ['Address', u.address],
    ['Locality', u.locality],
    ['City, state, pincode', `${u.city}, ${u.state} ${u.pincode}`],
  ];
  if (u.role !== 'ELECTRICIAN') {
    rows.push(['GSTIN', u.gstin ? <span className="mono">{u.gstin}</span> : undefined]);
    rows.push(['Service areas', u.serviceAreas?.length ? u.serviceAreas.join(', ') : undefined]);
  }
  if (u.role === 'DEALER') {
    rows.push(['Distributor', u.linkedDistributor ? <PartyLink party={u.linkedDistributor} /> : 'Not linked']);
  }
  if (u.role === 'DISTRIBUTOR') {
    rows.push(['Application ID', u.applicationId ? <span className="mono">{u.applicationId}</span> : undefined]);
  }
  rows.push(['Joined', date(u.createdAt)]);

  const status = userStatus(u.role, u.status);
  const awaitingDealer = u.role === 'ELECTRICIAN' && u.status === 'PENDING_APPROVAL';

  return (
    <>
      <PageHeader
        title={u.businessName ? `${u.name} · ${u.businessName}` : u.name}
        subtitle={
          <>
            {label(u.role)} <Badge tone={status.tone}>{status.text}</Badge>
          </>
        }
        actions={backLink}
      />

      {awaitingDealer ? (
        <Notice tone="amber">
          <span>
            He's waiting for his dealer to approve him. Until then he can browse the app as a guest but can't scan, earn or redeem. You can
            approve or reject him for the dealer on the <Link to="/electrician-requests">Electrician requests</Link> page.
          </span>
        </Notice>
      ) : null}

      <Card title="Details">
        <Details rows={rows} />
      </Card>

      <div className="stats">
        <Stat label="Available" value={num(u.wallet.available)} hint="points they can use" tone="green" />
        <Stat label="On hold" value={num(u.wallet.onHold)} hint="waiting for a cash handover" tone="amber" />
        <Stat label="Frozen" value={num(u.wallet.frozen)} hint="held during a dispute" tone="red" />
        <Stat label="In claims" value={num(u.wallet.inClaims)} hint="claimed from Pantan, not yet paid" tone="blue" />
        <Stat label="Lifetime earned" value={num(u.wallet.lifetimeEarned)} hint="points" />
        <Stat label="Products scanned" value={num(scans)} hint="product QR codes" />
      </div>

      <Card title="Recent points history" actions={<span className="muted">Latest 50</span>}>
        <Table rows={ledger} columns={LEDGER_COLUMNS} rowKey={(l) => l.id} empty="No points activity yet." />
      </Card>

      <Card title="Cash redemptions" actions={<span className="muted">Latest 20</span>}>
        <Table rows={redemptions} columns={REDEMPTION_COLUMNS} rowKey={(r) => r.id} empty="No redemptions yet." />
      </Card>

      {u.role === 'DISTRIBUTOR' ? (
        <Card title="Claims from Pantan" actions={<span className="muted">Latest 20</span>}>
          <Table rows={claims} columns={CLAIM_COLUMNS} rowKey={(c) => c.id} empty="No claims yet." />
        </Card>
      ) : null}
    </>
  );
}
