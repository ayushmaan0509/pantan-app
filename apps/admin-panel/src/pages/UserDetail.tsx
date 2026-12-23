import { type ReactNode, useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';

import { ApiError } from '@/api/client';
import { useAction, useData } from '@/api/hooks';
import { adminApi } from '@/api/ops';
import type {
  ClaimStatus,
  ClaimSummary,
  LedgerRow,
  LinkedDealer,
  OpenItems,
  Party,
  RedemptionRow,
  RedemptionState,
  StatusChange,
  UserDetail,
  UserStatusAction,
} from '@/api/types';
import { date, dateTime, label, num } from '@/lib/format';
import { idLabel, userStatus } from '@/lib/status';
import {
  Badge,
  Button,
  Card,
  type Column,
  Delta,
  Details,
  Dialog,
  ErrorBanner,
  Field,
  Icon,
  Loading,
  Notice,
  PageHeader,
  Stat,
  Table,
  type Tone,
  useToast,
} from '@/ui';

/**
 * One user (ADR-0011, ADR-0014 §3): their details, wallet, recent points history, cash redemptions
 * and, for distributors, their dealers and claims from Pantan. The admin can pause, resume or close
 * (terminate) the account here; every change is kept in the status history and the activity log.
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
  HELD: ['Waiting for the receiver', 'amber'],
  CASH_GIVEN: ['Cash given, waiting for confirmation', 'amber'],
  COMPLETED: ['Completed', 'green'],
  CANCELLED_RETURNING: ['Cancelled, points returning', 'amber'],
  RETURNED: ['Points returned', 'neutral'],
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

const ACTION_TEXT: Record<UserStatusAction, [text: string, tone: Tone]> = {
  PAUSE: ['Paused', 'red'],
  RESUME: ['Resumed', 'green'],
  TERMINATE: ['Closed', 'ink'],
};

/** admin_set_user_status accepts a reason of up to 300 characters. */
const REASON_MAX = 300;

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
  { header: 'Time', cell: (l) => strike(l, <span className="nowrap">{dateTime(l.createdAt)}</span>) },
  { header: 'What', cell: (l) => strike(l, l.title) },
  { header: 'Details', cell: (l) => strike(l, l.subtitle) },
  { header: 'Points', align: 'right', cell: (l) => strike(l, <Delta points={l.points} />) },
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
  { header: 'Date', cell: (r) => <span className="nowrap">{dateTime(r.createdAt)}</span> },
  { header: 'This user was', cell: (r) => (r.asRedeemer ? 'Redeemer (cashed out points)' : 'Receiver (gave cash)') },
  { header: 'Other person', cell: (r) => <PartyLink party={r.counterparty} /> },
  { header: 'Points', align: 'right', cell: (r) => num(r.points) },
  {
    header: 'State',
    cell: (r) => {
      const [text, tone] = REDEMPTION_STATE[r.state] ?? [label(r.state), 'neutral'];
      return <Badge tone={tone}>{text}</Badge>;
    },
  },
];

const CLAIM_COLUMNS: Column<ClaimSummary>[] = [
  { header: 'ID', cell: (c) => <span className="mono">{c.id}</span> },
  { header: 'Submitted', cell: (c) => <span className="nowrap">{dateTime(c.createdAt)}</span> },
  { header: 'Points', align: 'right', cell: (c) => num(c.points) },
  { header: 'Status', cell: (c) => <Badge tone={CLAIM_TONE[c.status]}>{label(c.status)}</Badge> },
  { header: 'Paid on', cell: (c) => <span className="nowrap">{date(c.paidAt)}</span> },
  {
    header: 'Notes',
    cell: (c) =>
      c.notes || c.paymentRef ? (
        <>
          {c.notes ? <div className="note-text">{c.notes}</div> : null}
          {c.paymentRef ? (
            <div className="muted">
              UTR <span className="mono">{c.paymentRef}</span>
            </div>
          ) : null}
        </>
      ) : (
        <span className="muted">—</span>
      ),
  },
];

const DEALER_COLUMNS: Column<LinkedDealer>[] = [
  { header: 'Dealer ID', cell: (d) => <span className="mono nowrap">{d.publicId}</span> },
  {
    header: 'Shop',
    cell: (d) => (
      <>
        {d.businessName ?? d.name}
        {d.businessName ? <div className="muted">{d.name}</div> : null}
      </>
    ),
  },
  { header: 'Mobile', cell: (d) => <span className="mono">{d.mobile}</span> },
  { header: 'City', cell: (d) => d.city },
  {
    header: 'Status',
    cell: (d) => {
      const s = userStatus('DEALER', d.status);
      return <Badge tone={s.tone}>{s.text}</Badge>;
    },
  },
  { header: 'Points available', align: 'right', cell: (d) => num(d.available) },
];

const HISTORY_COLUMNS: Column<StatusChange>[] = [
  { header: 'When', cell: (e) => <span className="nowrap">{dateTime(e.at)}</span> },
  {
    header: 'Action',
    cell: (e) => {
      const [text, tone] = ACTION_TEXT[e.action];
      return <Badge tone={tone}>{text}</Badge>;
    },
  },
  { header: 'Reason', cell: (e) => e.reason ?? <span className="muted">No reason given</span> },
  { header: 'By', cell: (e) => e.by },
];

/** Back to the list this page was opened from (keeping its filters), else to Users. */
function BackButton() {
  const navigate = useNavigate();
  const location = useLocation();
  const canGoBack = location.key !== 'default';
  return (
    <Button onClick={() => (canGoBack ? navigate(-1) : navigate('/users'))}>
      ← Back
    </Button>
  );
}

export function UserDetailPage() {
  const { uid = '' } = useParams();
  const q = useData(['admin_get_user', { uid }], () => adminApi.getUser({ uid }));

  if (q.isPending) return <Loading />;
  if (q.isError) {
    if (q.error instanceof ApiError && q.error.code === 'NOT_FOUND') {
      return <PageHeader title="No such user" subtitle="This person isn't in the app. The link may be wrong." actions={<BackButton />} />;
    }
    return (
      <>
        <PageHeader title="User" actions={<BackButton />} />
        <ErrorBanner error={q.error} onRetry={() => void q.refetch()} />
      </>
    );
  }
  return <UserView detail={q.data} />;
}

function UserView({ detail }: { detail: UserDetail }) {
  const { user: u, ledger, redemptions, claims, scans } = detail;
  const statusHistory = detail.statusHistory ?? [];
  const dealers = detail.dealers ?? [];
  const [changing, setChanging] = useState<UserStatusAction | null>(null);
  const toast = useToast();

  const rows: [string, ReactNode][] = [
    [idLabel(u.role), <span className="mono">{u.publicId}</span>],
    ['Username', u.username],
    [
      'Mobile',
      <>
        <a href={`tel:+91${u.mobile}`}>{u.mobile}</a>{' '}
        <Badge tone={u.mobileVerified ? 'green' : 'amber'}>{u.mobileVerified ? 'Verified' : 'Not verified'}</Badge>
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
    rows.push(['Dealers', `${num(u.dealerCount ?? dealers.length)} active or paused`]);
  }
  rows.push(['Joined', date(u.createdAt)]);

  const status = userStatus(u.role, u.status);
  const closed = u.status === 'TERMINATED';
  const paused = u.status === 'BLOCKED';
  const name = u.businessName ? `${u.name} · ${u.businessName}` : u.name;

  const actions = (
    <>
      {paused ? (
        <Button variant="primary" onClick={() => setChanging('RESUME')}>
          <Icon name="play" /> Resume
        </Button>
      ) : closed ? null : (
        <Button onClick={() => setChanging('PAUSE')}>
          <Icon name="pause" /> Pause
        </Button>
      )}
      {closed ? null : (
        <Button variant="danger" onClick={() => setChanging('TERMINATE')}>
          <Icon name="ban" /> Terminate
        </Button>
      )}
      <BackButton />
    </>
  );

  return (
    <>
      <PageHeader
        title={name}
        subtitle={
          <span className="row gap">
            {label(u.role)} <Badge tone={status.tone}>{status.text}</Badge>
          </span>
        }
        actions={actions}
      />

      <StatusNotice detail={detail} />

      <Card title="Details">
        <Details rows={rows} />
      </Card>

      <div className="stats">
        <Stat label="Available" value={num(u.wallet.available)} hint="points they can use" tone="green" />
        <Stat label="On hold" value={num(u.wallet.onHold)} hint="in a cash request, not yet confirmed" tone="amber" />
        <Stat label="Frozen" value={num(u.wallet.frozen)} hint="held during a dispute" tone="red" />
        <Stat label="In claims" value={num(u.wallet.inClaims)} hint="claimed from Pantan, not yet paid" tone="blue" />
        <Stat label="Lifetime earned" value={num(u.wallet.lifetimeEarned)} hint="points" />
        <Stat label="Products scanned" value={num(scans)} hint="product QR codes" />
      </div>

      {u.role === 'DISTRIBUTOR' ? (
        <Card title={`Dealers (${num(dealers.length)})`} actions={<span className="muted">By shop name{dealers.length >= 200 ? ', first 200' : ''}</span>}>
          <DealerTable dealers={dealers} />
        </Card>
      ) : null}

      <Card
        title="Recent points history"
        actions={
          <span className="row gap">
            <span className="muted">Latest 50</span>
            <Link className="btn btn-secondary btn-small" to={`/transactions?q=${encodeURIComponent(u.publicId)}`}>
              All transactions <Icon name="arrow" />
            </Link>
          </span>
        }
      >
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

      {statusHistory.length > 0 ? (
        <Card title="Account status history" actions={<span className="muted">Pauses, resumes and closures, newest first</span>}>
          <Table rows={statusHistory} columns={HISTORY_COLUMNS} rowKey={(e) => `${e.at}-${e.action}`} />
        </Card>
      ) : null}

      {changing ? (
        <StatusDialog
          detail={detail}
          action={changing}
          onClose={() => setChanging(null)}
          onDone={(title, text) => {
            setChanging(null);
            toast.success(title, text);
          }}
        />
      ) : null}
    </>
  );
}

function DealerTable({ dealers }: { dealers: LinkedDealer[] }) {
  const navigate = useNavigate();
  return (
    <Table
      rows={dealers}
      columns={DEALER_COLUMNS}
      rowKey={(d) => d.uid}
      onRowClick={(d) => navigate(`/users/${d.uid}`)}
      empty="No dealers have signed up under this distributor yet."
    />
  );
}

/** Why the account isn't simply active: paused, closed, or waiting for an approval. */
function StatusNotice({ detail }: { detail: UserDetail }) {
  const u = detail.user;
  const last = (action: UserStatusAction) => (detail.statusHistory ?? []).find((e) => e.action === action);

  if (u.status === 'BLOCKED') {
    const e = last('PAUSE');
    return (
      <Notice tone="red">
        <span>
          <strong>Paused{e ? ` on ${dateTime(e.at)} by ${e.by}` : u.statusChangedAt ? ` on ${dateTime(u.statusChangedAt)}` : ''}.</strong>{' '}
          {e?.reason ? <>Reason: “{e.reason}”. </> : null}
          He can't sign in or use the app; he's told "Your account is paused. Contact Pantan." Resume puts him back to{' '}
          {u.pausedFrom === 'PENDING_APPROVAL' ? 'awaiting approval, as he was' : 'active'}.
        </span>
      </Notice>
    );
  }
  if (u.status === 'TERMINATED') {
    const e = last('TERMINATE');
    return (
      <Notice tone="ink">
        <span>
          <strong>Account closed{e ? ` on ${dateTime(e.at)} by ${e.by}` : u.statusChangedAt ? ` on ${dateTime(u.statusChangedAt)}` : ''}.</strong>{' '}
          {e?.reason ? <>Reason: “{e.reason}”. </> : null}
          This can't be undone. His points stay in the records but can never be used, and the app tells him "This account has been closed."
        </span>
      </Notice>
    );
  }
  if (u.status === 'PENDING_APPROVAL') {
    if (u.role === 'ELECTRICIAN') {
      return (
        <Notice tone="amber">
          <span>
            He's waiting for his dealer to approve him. Until then he can browse the app as a guest but can't scan, earn or redeem. You can
            approve or reject him for the dealer on the <Link to="/approval-requests?who=electricians">Approval requests</Link> page.
          </span>
        </Notice>
      );
    }
    if (u.role === 'DEALER') {
      return (
        <Notice tone="amber">
          <span>
            He's waiting for {u.linkedDistributor ? <PartyLink party={u.linkedDistributor} /> : 'his distributor'} to approve him. Until then
            he can browse the app as a guest but can't scan box codes, take cash requests or redeem. You can approve or reject him for the
            distributor on the <Link to="/approval-requests?who=dealers">Approval requests</Link> page.
          </span>
        </Notice>
      );
    }
    return (
      <Notice tone="amber">
        <span>
          Their application is waiting for Pantan. Approve or reject it on the <Link to="/applications">Distributor applications</Link> page.
        </span>
      </Notice>
    );
  }
  return null;
}

/** Plain lines for the open items that carry on if he's paused or closed. */
function openLines(o: OpenItems | undefined): string[] {
  if (!o) return [];
  const n = (count: number, one: string, many: string) => (count > 0 ? [`${num(count)} ${count === 1 ? one : many}`] : []);
  return [
    ...n(o.redemptionsAsRedeemer, 'cash redemption he started is still open', 'cash redemptions he started are still open'),
    ...n(o.redemptionsAsReceiver, 'cash request is waiting on him to hand over cash', 'cash requests are waiting on him to hand over cash'),
    ...n(o.claims, 'claim to Pantan is not paid yet', 'claims to Pantan are not paid yet'),
    ...n(o.disputes, 'dispute is open', 'disputes are open'),
    ...n(o.requests, 'approval request is waiting', 'approval requests are waiting'),
  ];
}

/** Pause, resume or terminate, each with its own explanation. */
function StatusDialog({
  detail,
  action,
  onClose,
  onDone,
}: {
  detail: UserDetail;
  action: UserStatusAction;
  onClose: () => void;
  onDone: (title: string, text: string) => void;
}) {
  const u = detail.user;
  const [reason, setReason] = useState('');
  const [confirm, setConfirm] = useState('');
  const set = useAction(adminApi.setUserStatus);
  const busy = set.isPending;
  const who = u.businessName ?? u.name;
  const why = reason.trim();
  const typedOk = confirm.trim().toUpperCase() === u.publicId.toUpperCase();
  const open = openLines(detail.openItems);

  const warning =
    open.length > 0 && action !== 'RESUME' ? (
      <Notice tone="amber">
        <span>
          <strong>Open items carry on under their own rules:</strong>
          <ul className="danger-list" style={{ margin: '6px 0 0' }}>
            {open.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
          Their timers still run, and you can still settle disputes and claims.
        </span>
      </Notice>
    ) : null;

  const reasonField = (
    <Field
      label={action === 'RESUME' ? 'Reason (optional)' : 'Reason'}
      value={reason}
      onChange={setReason}
      maxLength={REASON_MAX}
      required={action !== 'RESUME'}
      multiline
      autoFocus
      hint={`Kept in his status history and the activity log; he isn't shown it. ${reason.length}/${REASON_MAX} characters.`}
    />
  );

  const submit = (title: string, text: string) =>
    set.mutate(
      { uid: u.uid, action, reason: why || undefined, confirm: action === 'TERMINATE' ? confirm.trim() : undefined },
      { onSuccess: () => onDone(title, text) },
    );

  let title: string;
  let body: ReactNode;
  let footer: ReactNode;
  const cancel = (
    <Button onClick={onClose} disabled={busy}>
      Cancel
    </Button>
  );

  if (action === 'PAUSE') {
    title = `Pause ${who}?`;
    body = (
      <>
        <p>
          While paused, {u.name} (<span className="mono">{u.publicId}</span>) can't sign in or use the app: every action is refused, and he's told
          "Your account is paused. Contact Pantan." His points stay as they are.
        </p>
        <p>You can resume him at any time.</p>
        {warning}
        {reasonField}
      </>
    );
    footer = (
      <>
        {cancel}
        <Button variant="primary" loading={busy} disabled={!why} onClick={() => submit(`Paused ${who}`, "He can't use the app until you resume him.")}>
          <Icon name="pause" /> Pause account
        </Button>
      </>
    );
  } else if (action === 'RESUME') {
    const back = u.pausedFrom === 'PENDING_APPROVAL' ? 'awaiting approval, as he was before the pause' : 'active';
    title = `Resume ${who}?`;
    body = (
      <>
        <p>
          {u.name} (<span className="mono">{u.publicId}</span>) goes back to <strong>{back}</strong> and can sign in again straight away.
        </p>
        {reasonField}
      </>
    );
    footer = (
      <>
        {cancel}
        <Button variant="primary" loading={busy} onClick={() => submit(`Resumed ${who}`, `The account is ${back === 'active' ? 'active' : 'awaiting approval'} again.`)}>
          <Icon name="play" /> Resume account
        </Button>
      </>
    );
  } else {
    title = `Terminate ${who}?`;
    body = (
      <>
        <p>
          <strong>This closes the account for good. It can't be undone from the panel.</strong>
        </p>
        <ul className="danger-list">
          <li>
            {u.name} can't sign in again; the app tells him "This account has been closed."
          </li>
          <li>
            His {num(u.wallet.available)} available points stay in the records but can never be used.
          </li>
          <li>Approval requests he sent are cancelled, and a pending distributor application is rejected.</li>
          <li>People waiting for him to approve them are rejected and told, so they can choose someone else.</li>
        </ul>
        <p className="muted">To stop him for a while instead, use Pause.</p>
        {warning}
        {reasonField}
        <Field
          label={`Type ${u.publicId} to confirm`}
          value={confirm}
          onChange={setConfirm}
          maxLength={40}
          required
          autoComplete="off"
          placeholder={u.publicId}
          error={confirm.trim() !== '' && !typedOk ? `That doesn't match ${u.publicId}.` : undefined}
        />
      </>
    );
    footer = (
      <>
        {cancel}
        <Button
          variant="danger"
          loading={busy}
          disabled={!why || !typedOk}
          onClick={() => submit(`Closed ${who}'s account`, "This can't be undone. Their requests were cancelled or rejected.")}
        >
          <Icon name="ban" /> Terminate for good
        </Button>
      </>
    );
  }

  return (
    <Dialog
      open
      danger={action === 'TERMINATE'}
      title={title}
      onClose={() => {
        if (!busy) onClose();
      }}
      footer={footer}
    >
      {body}
      <ErrorBanner error={set.error} />
    </Dialog>
  );
}
