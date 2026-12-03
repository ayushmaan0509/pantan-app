import './Customise.css';

import { type ReactNode, useState } from 'react';
import { Link } from 'react-router-dom';

import { useAction, usePaged } from '@/api/hooks';
import { adminApi } from '@/api/ops';
import type { ElectricianRequestRow, ElectricianRequestStatus, Party } from '@/api/types';
import { date, dateTime, label } from '@/lib/format';
import {
  Badge,
  Button,
  Card,
  type Column,
  Details,
  Dialog,
  ErrorBanner,
  Field,
  LoadMore,
  Loading,
  Notice,
  PageHeader,
  Table,
  Tabs,
  type Tone,
} from '@/ui';

/**
 * Electrician requests (ADR-0013 §2): a new electrician names his dealer when he signs up and
 * browses as a guest until that dealer approves him. Dealers decide in their app; here the admin
 * can see every request and decide for a dealer who isn't responding. The activity log records it.
 */

const TABS: { value: ElectricianRequestStatus; label: string }[] = [
  { value: 'PENDING', label: 'Waiting' },
  { value: 'APPROVED', label: 'Approved' },
  { value: 'REJECTED', label: 'Rejected' },
  { value: 'CANCELLED', label: 'Cancelled' },
];

const EMPTY: Record<ElectricianRequestStatus, string> = {
  PENDING: 'No electricians are waiting for their dealer.',
  APPROVED: 'No approved requests yet.',
  REJECTED: 'No rejected requests.',
  CANCELLED: 'No cancelled requests. A request is cancelled when the electrician switches to another dealer.',
};

const TONE: Record<ElectricianRequestStatus, Tone> = { PENDING: 'amber', APPROVED: 'green', REJECTED: 'red', CANCELLED: 'neutral' };
const STATUS_TEXT: Record<ElectricianRequestStatus, string> = {
  PENDING: 'Waiting for dealer',
  APPROVED: 'Approved',
  REJECTED: 'Rejected',
  CANCELLED: 'Cancelled',
};

/** admin_reject_electrician accepts up to 300 characters. */
const REASON_MAX = 300;
const DAY_MS = 86_400_000;

/** "Today", "1 day" or "12 days": how long a request has waited. */
function waited(iso: string, now: number): string {
  const days = Math.floor((now - Date.parse(iso)) / DAY_MS);
  return days < 1 ? 'Today' : days === 1 ? '1 day' : `${days} days`;
}

/** 'DEALER' → "the dealer", otherwise the admin's email. `start`: at the start of a sentence. */
function decider(by: string | undefined, start = false): string {
  if (!by) return '—';
  if (by === 'DEALER') return start ? 'The dealer' : 'the dealer';
  return `${by} (admin)`;
}

function shop(p: Party): string {
  return p.businessName ?? p.name;
}

function PartyCell({ p, business }: { p: Party; business?: boolean }) {
  return (
    <>
      <Link to={`/users/${p.uid}`} onClick={(e) => e.stopPropagation()}>
        {business ? shop(p) : p.name}
      </Link>
      <div className="muted">{[business && p.businessName ? p.name : null, p.publicId, p.city].filter(Boolean).join(' · ')}</div>
    </>
  );
}

/** The tab names the status, so the table doesn't repeat it. */
function columns(status: ElectricianRequestStatus, now: number): Column<ElectricianRequestRow>[] {
  const request: Column<ElectricianRequestRow> = { header: 'Request', cell: (r) => <span className="mono nowrap">{r.requestId}</span> };
  const electrician: Column<ElectricianRequestRow> = { header: 'Electrician', cell: (r) => <PartyCell p={r.electrician} /> };
  const dealer: Column<ElectricianRequestRow> = { header: 'Dealer', cell: (r) => <PartyCell p={r.dealer} business /> };
  const requested: Column<ElectricianRequestRow> = { header: 'Requested', cell: (r) => dateTime(r.requestedAt) };
  if (status === 'PENDING') {
    return [
      request,
      electrician,
      { header: 'Mobile', cell: (r) => <a className="mono nowrap" href={`tel:+91${r.electrician.mobile}`} onClick={(e) => e.stopPropagation()}>{r.electrician.mobile}</a> },
      dealer,
      requested,
      {
        header: 'Waiting',
        cell: (r) => {
          const w = waited(r.requestedAt, now);
          return Date.parse(r.requestedAt) < now - 3 * DAY_MS ? <Badge tone="amber">{w}</Badge> : w;
        },
      },
    ];
  }
  return [
    request,
    electrician,
    dealer,
    requested,
    {
      header: status === 'CANCELLED' ? 'Cancelled' : 'Decided',
      cell: (r) => (
        <>
          <div className="nowrap">{date(r.decidedAt)}</div>
          {r.status === 'CANCELLED' ? null : <div className="muted">by {decider(r.decidedBy)}</div>}
        </>
      ),
    },
    ...(status === 'REJECTED' ? [{ header: 'Reason', cell: (r: ElectricianRequestRow) => r.rejectReason ?? <span className="muted">No reason given</span> }] : []),
  ];
}

export function ElectricianRequestsPage() {
  const [status, setStatus] = useState<ElectricianRequestStatus>('PENDING');
  const [typed, setTyped] = useState('');
  const [dealerId, setDealerId] = useState('');
  const [selected, setSelected] = useState<ElectricianRequestRow | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const list = usePaged(['admin_list_electrician_requests', { status, dealerId }], (cursor) =>
    adminApi.listElectricianRequests({ status, dealerId: dealerId || undefined, cursor }),
  );
  const now = Date.now();

  return (
    <>
      <PageHeader
        title="Electrician requests"
        subtitle="A new electrician names his dealer when he signs up, and browses as a guest until that dealer approves him. Dealers decide in their app; you can approve or reject here for a dealer who isn't responding. Waiting requests are listed oldest first."
        actions={
          <Button onClick={() => void list.refetch()} loading={list.isRefetching}>
            Refresh
          </Button>
        }
      />
      {done ? (
        <Notice tone="green">
          <span>{done}</span>
          <Button small variant="ghost" onClick={() => setDone(null)}>
            Dismiss
          </Button>
        </Notice>
      ) : null}
      <Card>
        <Tabs value={status} onChange={setStatus} tabs={TABS} />
        <form
          className="toolbar"
          onSubmit={(e) => {
            e.preventDefault();
            setDealerId(typed.trim().toUpperCase());
          }}
        >
          <Field label="Dealer ID" value={typed} onChange={setTyped} placeholder="e.g. DL-2231" maxLength={20} />
          <Button type="submit">Filter</Button>
          {dealerId ? (
            <Button
              variant="ghost"
              onClick={() => {
                setTyped('');
                setDealerId('');
              }}
            >
              Show all dealers
            </Button>
          ) : null}
        </form>
        <ErrorBanner error={list.error} onRetry={() => void list.refetch()} />
        {list.data ? (
          <>
            <Table
              rows={list.items}
              columns={columns(status, now)}
              rowKey={(r) => r.requestId}
              onRowClick={setSelected}
              empty={dealerId ? `No ${STATUS_TEXT[status].toLowerCase()} requests for ${dealerId}.` : EMPTY[status]}
            />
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
          onDone={(message) => {
            setSelected(null);
            setDone(message);
          }}
        />
      ) : null}
    </>
  );
}

type Step = 'view' | 'approve' | 'reject';

type Decision = { kind: 'approve'; requestId: string } | { kind: 'reject'; requestId: string; reason?: string };

function decide(d: Decision): Promise<ElectricianRequestRow> {
  return d.kind === 'approve'
    ? adminApi.approveElectrician({ requestId: d.requestId })
    : adminApi.rejectElectrician({ requestId: d.requestId, reason: d.reason });
}

/** The request's details; a waiting one can be approved or rejected after a confirmation step. */
function RequestDialog({ request: r, onClose, onDone }: { request: ElectricianRequestRow; onClose: () => void; onDone: (message: string) => void }) {
  const [step, setStep] = useState<Step>('view');
  const [reason, setReason] = useState('');
  const action = useAction(decide);
  const busy = action.isPending;
  const el = r.electrician;
  const dealer = shop(r.dealer);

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
    title = `Approve ${el.name}?`;
    body = (
      <>
        <p>
          You're approving <strong>{el.name}</strong> (<span className="mono">{el.publicId}</span>) on behalf of <strong>{dealer}</strong>{' '}
          (<span className="mono">{r.dealer.publicId}</span>).
        </p>
        <p>
          His account becomes active at once: he can scan products, earn points and redeem at any dealer. He gets a "You're approved"
          notification. The activity log records that you approved him, not the dealer.
        </p>
        <p>
          <strong>This can't be undone.</strong>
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
            action.mutate({ kind: 'approve', requestId: r.requestId }, { onSuccess: () => onDone(`Approved ${el.name}. His account is now active.`) })
          }
        >
          Approve electrician
        </Button>
      </>
    );
  } else if (step === 'reject') {
    title = `Reject ${el.name}'s request?`;
    body = (
      <>
        <p>
          You're rejecting <strong>{el.name}</strong>'s request to join under <strong>{dealer}</strong>, on the dealer's behalf.
        </p>
        <p>
          He stays a guest: he can browse the app but can't scan or redeem. He's told the request wasn't approved, with your reason if you
          give one, and can send a request to a different dealer.
        </p>
        <Field
          label="Reason (optional)"
          value={reason}
          onChange={setReason}
          maxLength={REASON_MAX}
          multiline
          hint={`Shown to the electrician in his notification. ${reason.length}/${REASON_MAX} characters.`}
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
              { kind: 'reject', requestId: r.requestId, reason: reason.trim() || undefined },
              { onSuccess: () => onDone(`Rejected ${el.name}'s request to join under ${dealer}.`) },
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
      ['Status', <Badge tone={TONE[r.status]}>{STATUS_TEXT[r.status]}</Badge>],
      ['Requested', dateTime(r.requestedAt)],
    ];
    if (r.decidedAt) rows.push([r.status === 'CANCELLED' ? 'Cancelled' : 'Decided', dateTime(r.decidedAt)]);
    if (r.status === 'APPROVED' || r.status === 'REJECTED') rows.push(['Decided by', decider(r.decidedBy, true)]);
    if (r.status === 'REJECTED') rows.push(['Reason', r.rejectReason ?? 'No reason given']);
    body = (
      <>
        {r.status === 'CANCELLED' ? (
          <p className="muted">The electrician switched to another dealer, which cancelled this request.</p>
        ) : null}
        <h3 className="cu-section">Electrician</h3>
        <Details rows={partyRows(el)} />
        <h3 className="cu-section">Dealer</h3>
        <Details rows={partyRows(r.dealer)} />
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

function partyRows(p: Party): [string, ReactNode][] {
  return [
    ['Name', p.name],
    ['Business', p.businessName],
    ['ID', <Link to={`/users/${p.uid}`} className="mono">{p.publicId}</Link>],
    ['Role', label(p.role)],
    ['Mobile', <a href={`tel:+91${p.mobile}`}>{p.mobile}</a>],
    ['City', p.city],
  ];
}
