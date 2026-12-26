import './Customise.css';

import { type MouseEvent, type ReactNode, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';

import { useAlerts } from '@/alerts/AlertsProvider';
import { useAction, usePaged } from '@/api/hooks';
import { adminApi } from '@/api/ops';
import type { DealerRequestRow, DealerRequestStatus, Party, RequestingDealer } from '@/api/types';
import { date, dateTime, label } from '@/lib/format';
import { idLabel } from '@/lib/status';
import {
  Badge,
  Button,
  Card,
  type Column,
  Details,
  Dialog,
  ErrorBanner,
  Field,
  Icon,
  LoadMore,
  Loading,
  PageHeader,
  Table,
  Tabs,
  type Tone,
  useToast,
} from '@/ui';

/**
 * Dealer requests (ADR-0025, superseding ADR-0014 §2 on who decides). A new dealer names his
 * distributor when he signs up, and browses the app as a guest until Pantan approves him here. The
 * distributor no longer decides: he's told once the dealer is approved.
 *
 * The status lives in the URL (?status=APPROVED), so the alarm's Open button and Back land on the
 * right list.
 */

type Status = DealerRequestStatus;

const STATUS_TABS: { value: Status; label: string }[] = [
  { value: 'PENDING', label: 'Waiting' },
  { value: 'APPROVED', label: 'Approved' },
  { value: 'REJECTED', label: 'Rejected' },
  { value: 'CANCELLED', label: 'Cancelled' },
];

const TONE: Record<Status, Tone> = { PENDING: 'amber', APPROVED: 'green', REJECTED: 'red', CANCELLED: 'neutral' };

/** admin_reject_dealer accepts up to 300 characters. */
const REASON_MAX = 300;
const DAY_MS = 86_400_000;

const CANCELLED =
  'A request is cancelled when the dealer switches to another distributor (a new request takes its place), or when his account is closed.';

function statusText(s: Status): string {
  return s === 'PENDING' ? 'Waiting for Pantan' : label(s);
}

/** "Today", "1 day" or "12 days": how long a request has waited. */
function waited(iso: string, now: number): string {
  const days = Math.floor((now - Date.parse(iso)) / DAY_MS);
  return days < 1 ? 'Today' : days === 1 ? '1 day' : `${days} days`;
}

/** Who decided: an admin's email, or the distributor on requests decided before ADR-0025. */
function decider(by: string | undefined, start = false): string {
  if (!by) return '—';
  if (by === 'DISTRIBUTOR') return `${start ? 'The' : 'the'} distributor`;
  return `${by} (admin)`;
}

function shop(p: Party): string {
  return p.businessName ?? p.name;
}

function PartyCell({ p }: { p: Party }) {
  return (
    <>
      <Link to={`/users/${p.uid}`} onClick={(e) => e.stopPropagation()}>
        {shop(p)}
      </Link>
      <div className="muted">{[p.businessName ? p.name : null, p.publicId, p.city].filter(Boolean).join(' · ')}</div>
    </>
  );
}

function ContactCell({ d }: { d: RequestingDealer }) {
  const stop = (e: MouseEvent) => e.stopPropagation();
  return (
    <>
      <a className="mono nowrap" href={`tel:+91${d.mobile}`} onClick={stop}>
        {d.mobile}
      </a>
      {d.email ? (
        <div className="muted">
          <a href={`mailto:${d.email}`} onClick={stop}>
            {d.email}
          </a>
        </div>
      ) : null}
    </>
  );
}

/** The status tab names the status, so the table doesn't repeat it. */
function columns(status: Status, now: number): Column<DealerRequestRow>[] {
  const cols: Column<DealerRequestRow>[] = [
    { header: 'Request', cell: (r) => <span className="mono nowrap">{r.requestId}</span> },
    // A dealer's shop name is what people know him by.
    { header: 'Dealer', cell: (r) => <PartyCell p={r.dealer} /> },
    { header: 'Mobile / email', cell: (r) => <ContactCell d={r.dealer} /> },
    { header: 'Chosen distributor', cell: (r) => <PartyCell p={r.distributor} /> },
    { header: 'Requested', cell: (r) => <span className="nowrap">{dateTime(r.requestedAt)}</span> },
  ];
  if (status === 'PENDING') {
    cols.push({
      header: 'Waiting',
      cell: (r) => {
        const w = waited(r.requestedAt, now);
        return Date.parse(r.requestedAt) < now - 3 * DAY_MS ? <Badge tone="amber">{w}</Badge> : w;
      },
    });
    return cols;
  }
  cols.push({
    header: status === 'CANCELLED' ? 'Cancelled' : 'Decided',
    cell: (r) => (
      <>
        <div className="nowrap">{date(r.decidedAt)}</div>
        {r.status === 'CANCELLED' ? null : <div className="muted">by {decider(r.decidedBy)}</div>}
      </>
    ),
  });
  if (status === 'REJECTED') {
    cols.push({ header: 'Reason', cell: (r) => r.rejectReason ?? <span className="muted">No reason given</span> });
  }
  return cols;
}

function pickStatus(v: string | null): Status {
  return STATUS_TABS.find((t) => t.value === v)?.value ?? 'PENDING';
}

export function DealerRequestsPage() {
  const [params, setParams] = useSearchParams();
  const status = pickStatus(params.get('status'));
  const { counts } = useAlerts();
  const [typed, setTyped] = useState('');
  const [distributorId, setDistributorId] = useState('');
  const [selected, setSelected] = useState<DealerRequestRow | null>(null);
  const toast = useToast();
  const list = usePaged(['admin_list_dealer_requests', { status, distributorId }], (cursor) =>
    adminApi.listDealerRequests({ status, distributorId: distributorId || undefined, cursor }),
  );
  const now = Date.now();

  const setStatus = (s: Status) =>
    setParams(
      () => {
        const p = new URLSearchParams();
        if (s !== 'PENDING') p.set('status', s);
        return p;
      },
      { replace: true },
    );

  const empty =
    distributorId !== ''
      ? `No ${statusText(status).toLowerCase()} requests naming ${distributorId}.`
      : status === 'PENDING'
        ? 'No dealers are waiting for approval.'
        : status === 'CANCELLED'
          ? `No cancelled requests. ${CANCELLED}`
          : `No ${label(status).toLowerCase()} requests yet.`;

  return (
    <>
      <PageHeader
        title="Dealer requests"
        subtitle="A new dealer names his distributor when he signs up, and browses the app as a guest until Pantan approves him here. Waiting requests are listed oldest first."
      />
      <Card>
        <p className="muted cu-intro">
          Approve to make his dealer account active at once, linked to the distributor he chose: he can then scan box codes, take
          cash requests from electricians, redeem with that distributor and approve electricians. He's told either way, and the
          distributor is told when you approve.
        </p>
        <Tabs
          value={status}
          onChange={setStatus}
          tabs={STATUS_TABS.map((t) => (t.value === 'PENDING' ? { ...t, count: counts?.dealerRequests } : t))}
        />
        <form
          className="toolbar"
          onSubmit={(e) => {
            e.preventDefault();
            setDistributorId(typed.trim().toUpperCase());
          }}
        >
          <Field label={idLabel('DISTRIBUTOR')} value={typed} onChange={setTyped} placeholder="e.g. DS-0417" maxLength={20} />
          <Button type="submit">Filter</Button>
          {distributorId ? (
            <Button
              variant="ghost"
              onClick={() => {
                setTyped('');
                setDistributorId('');
              }}
            >
              Show all distributors
            </Button>
          ) : null}
          <span className="grow" />
          <Button onClick={() => void list.refetch()} loading={list.isRefetching}>
            <Icon name="refresh" /> Refresh
          </Button>
        </form>
        <ErrorBanner error={list.error} onRetry={() => void list.refetch()} />
        {list.data ? (
          <>
            <Table rows={list.items} columns={columns(status, now)} rowKey={(r) => r.requestId} onRowClick={setSelected} empty={empty} />
            <LoadMore hasMore={list.hasNextPage} loading={list.isFetchingNextPage} onClick={() => void list.fetchNextPage()} />
          </>
        ) : list.isPending ? (
          <Loading />
        ) : null}
      </Card>
      {selected ? (
        <RequestDialog
          request={selected}
          onClose={() => setSelected(null)}
          onDone={(title, detail) => {
            setSelected(null);
            toast.success(title, detail);
          }}
        />
      ) : null}
    </>
  );
}

type Step = 'view' | 'approve' | 'reject';

type Decision = { approve: true; requestId: string } | { approve: false; requestId: string; reason?: string };

/** The request's details; a waiting one can be approved or rejected after a confirmation step. */
function RequestDialog({ request: r, onClose, onDone }: { request: DealerRequestRow; onClose: () => void; onDone: (title: string, detail?: string) => void }) {
  const [step, setStep] = useState<Step>('view');
  const [reason, setReason] = useState('');
  const action = useAction((d: Decision) =>
    d.approve ? adminApi.approveDealer({ requestId: d.requestId }) : adminApi.rejectDealer({ requestId: d.requestId, reason: d.reason }),
  );
  const busy = action.isPending;
  const d = r.dealer;
  const name = shop(d);
  const dist = shop(r.distributor);

  const go = (next: Step) => {
    action.reset();
    setStep(next);
  };
  const back = (
    <Button onClick={() => go('view')} disabled={busy}>
      Back
    </Button>
  );

  let title: string;
  let body: ReactNode;
  let footer: ReactNode;

  if (step === 'approve') {
    title = `Approve ${name}?`;
    body = (
      <>
        <p>
          <strong>{name}</strong> (<span className="mono">{d.publicId}</span>) becomes an active dealer at once, linked to{' '}
          <strong>{dist}</strong> (<span className="mono">{r.distributor.publicId}</span>): he can scan box codes, take cash requests
          from electricians, redeem with {dist} and approve electricians.
        </p>
        <p>He gets a "You're approved" notification, and {dist} gets a "New Dealer Linked" one.</p>
        <p className="muted">If his account was paused while he waited, approving links him but he stays paused until you resume him on his user page.</p>
        <p>
          <strong>This can't be undone.</strong> To stop him later, pause or close his account on his user page.
        </p>
      </>
    );
    footer = (
      <>
        {back}
        <Button
          variant="primary"
          loading={busy}
          onClick={() =>
            action.mutate(
              { approve: true, requestId: r.requestId },
              { onSuccess: () => onDone(`Approved ${name}`, `He's linked to ${dist}; his dealer account is active unless it was paused while he waited.`) },
            )
          }
        >
          Approve dealer
        </Button>
      </>
    );
  } else if (step === 'reject') {
    title = `Reject ${name}'s request?`;
    body = (
      <>
        <p>
          You're rejecting <strong>{name}</strong>'s request to join Pantan Rewards as a dealer under <strong>{dist}</strong>.
        </p>
        <p>
          He stays a guest: he can browse the app but can't scan box codes, take cash requests or redeem. He's told the request wasn't
          approved, with your reason if you give one, and can send a new request, naming the same or another distributor. {dist}{' '}
          isn't told.
        </p>
        <Field
          label="Reason (optional)"
          value={reason}
          onChange={setReason}
          maxLength={REASON_MAX}
          multiline
          hint={`Shown to the dealer in his notification. ${reason.length}/${REASON_MAX} characters.`}
        />
      </>
    );
    footer = (
      <>
        {back}
        <Button
          variant="danger"
          loading={busy}
          onClick={() =>
            action.mutate(
              { approve: false, requestId: r.requestId, reason: reason.trim() || undefined },
              { onSuccess: () => onDone(`Rejected ${name}'s request`, 'He was told, and can send a new request.') },
            )
          }
        >
          Reject request
        </Button>
      </>
    );
  } else {
    title = `Request ${r.requestId}`;
    const rows: [string, ReactNode][] = [
      ['Status', <Badge tone={TONE[r.status]}>{statusText(r.status)}</Badge>],
      ['Requested', dateTime(r.requestedAt)],
    ];
    if (r.decidedAt) rows.push([r.status === 'CANCELLED' ? 'Cancelled' : 'Decided', dateTime(r.decidedAt)]);
    if (r.status === 'APPROVED' || r.status === 'REJECTED') rows.push(['Decided by', decider(r.decidedBy, true)]);
    if (r.status === 'REJECTED') rows.push(['Reason', r.rejectReason ?? 'No reason given']);
    body = (
      <>
        {r.status === 'CANCELLED' ? <p className="muted">{CANCELLED}</p> : null}
        <h3 className="cu-section">Dealer</h3>
        <Details rows={dealerRows(d)} />
        <h3 className="cu-section">Chosen distributor</h3>
        <Details rows={partyRows(r.distributor)} />
        <h3 className="cu-section">Request</h3>
        <Details rows={rows} />
      </>
    );
    footer =
      r.status === 'PENDING' ? (
        <>
          <Button onClick={onClose}>Close</Button>
          <Button variant="danger" onClick={() => go('reject')}>
            Reject…
          </Button>
          <Button variant="primary" onClick={() => go('approve')}>
            Approve…
          </Button>
        </>
      ) : (
        <Button onClick={onClose}>Close</Button>
      );
  }

  return (
    <Dialog
      open
      wide={step === 'view'}
      title={title}
      onClose={() => {
        if (!busy) onClose();
      }}
      footer={footer}
    >
      {body}
      <ErrorBanner error={action.error} />
    </Dialog>
  );
}

function idRow(p: Party): [string, ReactNode] {
  return [
    idLabel(p.role),
    <Link to={`/users/${p.uid}`} className="mono">
      {p.publicId}
    </Link>,
  ];
}

function dealerRows(d: RequestingDealer): [string, ReactNode][] {
  return [
    ['Shop', d.businessName],
    ['Owner', d.name],
    idRow(d),
    ['Mobile', <a href={`tel:+91${d.mobile}`}>{d.mobile}</a>],
    ['Email', d.email ? <a href={`mailto:${d.email}`}>{d.email}</a> : undefined],
    ['Address', d.address],
    ['City', d.city],
    ['State', d.state],
    ['PIN code', d.pincode ? <span className="mono">{d.pincode}</span> : undefined],
    ['GSTIN', d.gstin ? <span className="mono">{d.gstin}</span> : undefined],
  ];
}

function partyRows(p: Party): [string, ReactNode][] {
  return [
    ['Company', p.businessName],
    ['Contact', p.name],
    idRow(p),
    ['Mobile', <a href={`tel:+91${p.mobile}`}>{p.mobile}</a>],
    ['City', p.city],
  ];
}
