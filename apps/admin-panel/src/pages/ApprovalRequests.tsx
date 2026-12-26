import './Customise.css';

import { type ReactNode, useState } from 'react';
import { Link, Navigate, useSearchParams } from 'react-router-dom';

import { useAction, usePaged } from '@/api/hooks';
import { adminApi } from '@/api/ops';
import type { ElectricianRequestRow, Page, Party } from '@/api/types';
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
 * Electrician requests (ADR-0013 §2): a new electrician names his dealer when he signs up, and is a
 * guest until that dealer approves him. Dealers decide in their app; here the admin sees every
 * request and can decide on behalf of one who isn't responding. The activity log records that the
 * admin decided.
 *
 * New dealers are approved by Pantan itself, on the Dealer requests page (ADR-0025). That kind used
 * to be a second tab here: its old links (?who=dealers) go there.
 *
 * The status lives in the URL (?status=APPROVED), so the alarm's Open button and Back land on the
 * right list.
 */

type Status = 'PENDING' | 'APPROVED' | 'REJECTED' | 'CANCELLED';

/** One request of either kind: `person` asked to join under `approver`. */
type Req = {
  requestId: string;
  status: Status;
  requestedAt: string;
  decidedAt?: string;
  /** 'DEALER' / 'DISTRIBUTOR', or the admin's email. */
  decidedBy?: string;
  rejectReason?: string;
  person: Party;
  approver: Party;
};

const fromElectrician = (r: ElectricianRequestRow): Req => ({ ...r, person: r.electrician, approver: r.dealer });
const mapPage = <T,>(p: Page<T>, f: (row: T) => Req): Page<Req> => ({ items: p.items.map(f), nextCursor: p.nextCursor });

/** The words and calls for this kind of request. */
type Kind = {
  /** "electrician" */
  person: string;
  /** "dealer" */
  approver: string;
  /** decidedBy when the approver decided in the app. */
  approverCode: string;
  queryKey: string;
  list: (status: Status, approverId: string | undefined, cursor: string | undefined) => Promise<Page<Req>>;
  approve: (requestId: string) => Promise<unknown>;
  reject: (requestId: string, reason?: string) => Promise<unknown>;
  idExample: string;
  intro: string;
  approved: string;
  rejected: string;
  cancelled: string;
  emptyPending: string;
};

const ELECTRICIANS: Kind = {
  person: 'electrician',
  approver: 'dealer',
  approverCode: 'DEALER',
  queryKey: 'admin_list_electrician_requests',
  list: (status, dealerId, cursor) => adminApi.listElectricianRequests({ status, dealerId, cursor }).then((p) => mapPage(p, fromElectrician)),
  approve: (requestId) => adminApi.approveElectrician({ requestId }),
  reject: (requestId, reason) => adminApi.rejectElectrician({ requestId, reason }),
  idExample: 'e.g. DL-2231',
  intro: 'A new electrician names his dealer when he signs up, and browses as a guest until that dealer approves him in the app.',
  approved: `His account becomes active at once: he can scan products, earn points and redeem at any dealer. He gets a "You're approved" notification.`,
  rejected:
    "He stays a guest: he can browse the app but can't scan or redeem. He's told the request wasn't approved, with your reason if you give one, and can send a request to a different dealer.",
  cancelled: 'A request is cancelled when the electrician switches to another dealer, or when his account is closed.',
  emptyPending: 'No electricians are waiting for their dealer.',
};

const STATUS_TABS: { value: Status; label: string }[] = [
  { value: 'PENDING', label: 'Waiting' },
  { value: 'APPROVED', label: 'Approved' },
  { value: 'REJECTED', label: 'Rejected' },
  { value: 'CANCELLED', label: 'Cancelled' },
];

const TONE: Record<Status, Tone> = { PENDING: 'amber', APPROVED: 'green', REJECTED: 'red', CANCELLED: 'neutral' };

/** admin_reject_electrician / admin_reject_dealer accept up to 300 characters. */
const REASON_MAX = 300;
const DAY_MS = 86_400_000;

function cap(s: string): string {
  return s.charAt(0).toUpperCase() + s.slice(1);
}

function statusText(k: Kind, s: Status): string {
  return s === 'PENDING' ? `Waiting for ${k.approver}` : label(s);
}

/** "Today", "1 day" or "12 days": how long a request has waited. */
function waited(iso: string, now: number): string {
  const days = Math.floor((now - Date.parse(iso)) / DAY_MS);
  return days < 1 ? 'Today' : days === 1 ? '1 day' : `${days} days`;
}

/** The approver ("the dealer"), or the admin's email. `start`: at the start of a sentence. */
function decider(k: Kind, by: string | undefined, start = false): string {
  if (!by) return '—';
  if (by === k.approverCode) return `${start ? 'The' : 'the'} ${k.approver}`;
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

/** The status tab names the status, so the table doesn't repeat it. */
function columns(k: Kind, status: Status, now: number): Column<Req>[] {
  const request: Column<Req> = { header: 'Request', cell: (r) => <span className="mono nowrap">{r.requestId}</span> };
  const person: Column<Req> = { header: cap(k.person), cell: (r) => <PartyCell p={r.person} /> };
  const approver: Column<Req> = { header: cap(k.approver), cell: (r) => <PartyCell p={r.approver} business /> };
  const requested: Column<Req> = { header: 'Requested', cell: (r) => <span className="nowrap">{dateTime(r.requestedAt)}</span> };
  if (status === 'PENDING') {
    return [
      request,
      person,
      {
        header: 'Mobile',
        cell: (r) => (
          <a className="mono nowrap" href={`tel:+91${r.person.mobile}`} onClick={(e) => e.stopPropagation()}>
            {r.person.mobile}
          </a>
        ),
      },
      approver,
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
    person,
    approver,
    requested,
    {
      header: status === 'CANCELLED' ? 'Cancelled' : 'Decided',
      cell: (r) => (
        <>
          <div className="nowrap">{date(r.decidedAt)}</div>
          {r.status === 'CANCELLED' ? null : <div className="muted">by {decider(k, r.decidedBy)}</div>}
        </>
      ),
    },
    ...(status === 'REJECTED' ? [{ header: 'Reason', cell: (r: Req) => r.rejectReason ?? <span className="muted">No reason given</span> }] : []),
  ];
}

function pickStatus(v: string | null): Status {
  return STATUS_TABS.find((t) => t.value === v)?.value ?? 'PENDING';
}

export function ApprovalRequestsPage() {
  const [params, setParams] = useSearchParams();
  const status = pickStatus(params.get('status'));

  // Dealer requests have a page of their own since ADR-0025.
  if (params.get('who') === 'dealers') {
    return <Navigate to={status === 'PENDING' ? '/dealer-requests' : `/dealer-requests?status=${status}`} replace />;
  }

  const setStatus = (s: Status) =>
    setParams(
      () => {
        const p = new URLSearchParams();
        if (s !== 'PENDING') p.set('status', s);
        return p;
      },
      { replace: true },
    );

  return (
    <>
      <PageHeader
        title="Electrician requests"
        subtitle="New electricians wait for their dealer's approval. Dealers decide in the app; you can approve or reject here for one who isn't responding. Waiting requests are listed oldest first. New dealers are on the Dealer requests page: Pantan approves those."
      />
      <RequestList kind={ELECTRICIANS} status={status} onStatus={setStatus} />
    </>
  );
}

function RequestList({ kind: k, status, onStatus }: { kind: Kind; status: Status; onStatus: (s: Status) => void }) {
  const [typed, setTyped] = useState('');
  const [approverId, setApproverId] = useState('');
  const [selected, setSelected] = useState<Req | null>(null);
  const toast = useToast();
  const list = usePaged([k.queryKey, { status, approverId }], (cursor) => k.list(status, approverId || undefined, cursor));
  const now = Date.now();
  const empty =
    approverId !== ''
      ? `No ${statusText(k, status).toLowerCase()} requests for ${approverId}.`
      : status === 'PENDING'
        ? k.emptyPending
        : status === 'CANCELLED'
          ? `No cancelled requests. ${k.cancelled}`
          : `No ${label(status).toLowerCase()} requests yet.`;

  return (
    <>
      <Card>
        <p className="muted cu-intro">{k.intro}</p>
        <Tabs value={status} onChange={onStatus} tabs={STATUS_TABS} />
        <form
          className="toolbar"
          onSubmit={(e) => {
            e.preventDefault();
            setApproverId(typed.trim().toUpperCase());
          }}
        >
          <Field label={idLabel('DEALER')} value={typed} onChange={setTyped} placeholder={k.idExample} maxLength={20} />
          <Button type="submit">Filter</Button>
          {approverId ? (
            <Button
              variant="ghost"
              onClick={() => {
                setTyped('');
                setApproverId('');
              }}
            >
              Show all {k.approver}s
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
            <Table rows={list.items} columns={columns(k, status, now)} rowKey={(r) => r.requestId} onRowClick={setSelected} empty={empty} />
            <LoadMore hasMore={list.hasNextPage} loading={list.isFetchingNextPage} onClick={() => void list.fetchNextPage()} />
          </>
        ) : list.isPending ? (
          <Loading />
        ) : null}
      </Card>
      {selected ? (
        <RequestDialog
          kind={k}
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
function RequestDialog({ kind: k, request: r, onClose, onDone }: { kind: Kind; request: Req; onClose: () => void; onDone: (title: string, detail?: string) => void }) {
  const [step, setStep] = useState<Step>('view');
  const [reason, setReason] = useState('');
  const action = useAction((d: Decision) => (d.approve ? k.approve(d.requestId) : k.reject(d.requestId, d.reason)));
  const busy = action.isPending;
  const p = r.person;
  const name = p.name;
  const approverName = shop(r.approver);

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
          You're approving <strong>{name}</strong> (<span className="mono">{p.publicId}</span>) on behalf of <strong>{approverName}</strong>{' '}
          (<span className="mono">{r.approver.publicId}</span>).
        </p>
        <p>{k.approved} The activity log records that you approved him, not the {k.approver}.</p>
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
            action.mutate(
              { approve: true, requestId: r.requestId },
              { onSuccess: () => onDone(`Approved ${name}`, `His ${k.person} account is now active, under ${approverName}.`) },
            )
          }
        >
          Approve {k.person}
        </Button>
      </>
    );
  } else if (step === 'reject') {
    title = `Reject ${name}'s request?`;
    body = (
      <>
        <p>
          You're rejecting <strong>{name}</strong>'s request to join under <strong>{approverName}</strong>, on the {k.approver}'s behalf.
        </p>
        <p>{k.rejected}</p>
        <Field
          label="Reason (optional)"
          value={reason}
          onChange={setReason}
          maxLength={REASON_MAX}
          multiline
          hint={`Shown to the ${k.person} in his notification. ${reason.length}/${REASON_MAX} characters.`}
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
              { onSuccess: () => onDone(`Rejected ${name}'s request`, `He was told, and can choose a different ${k.approver}.`) },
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
      ['Status', <Badge tone={TONE[r.status]}>{statusText(k, r.status)}</Badge>],
      ['Requested', dateTime(r.requestedAt)],
    ];
    if (r.decidedAt) rows.push([r.status === 'CANCELLED' ? 'Cancelled' : 'Decided', dateTime(r.decidedAt)]);
    if (r.status === 'APPROVED' || r.status === 'REJECTED') rows.push(['Decided by', decider(k, r.decidedBy, true)]);
    if (r.status === 'REJECTED') rows.push(['Reason', r.rejectReason ?? 'No reason given']);
    body = (
      <>
        {r.status === 'CANCELLED' ? <p className="muted">{k.cancelled}</p> : null}
        <h3 className="cu-section">{cap(k.person)}</h3>
        <Details rows={partyRows(p)} />
        <h3 className="cu-section">{cap(k.approver)}</h3>
        <Details rows={partyRows(r.approver)} />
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
    [
      idLabel(p.role),
      <Link to={`/users/${p.uid}`} className="mono">
        {p.publicId}
      </Link>,
    ],
    ['Mobile', <a href={`tel:+91${p.mobile}`}>{p.mobile}</a>],
    ['City', p.city],
  ];
}
