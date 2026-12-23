import './Claims.css';

import { type ReactNode, useState } from 'react';

import { useAlerts } from '@/alerts/AlertsProvider';
import { useAction, usePaged } from '@/api/hooks';
import { adminApi } from '@/api/ops';
import type { ClaimRow, ClaimStatus } from '@/api/types';
import { date, dateTime, inr, label, num } from '@/lib/format';
import { invoiceUrl } from '@/lib/supabase';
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
  useToast,
} from '@/ui';

type Filter = ClaimStatus | 'OPEN';

const TABS: { value: Filter; label: string }[] = [
  { value: 'OPEN', label: 'Open' },
  { value: 'SUBMITTED', label: 'Submitted' },
  { value: 'UNDER_REVIEW', label: 'Under review' },
  { value: 'APPROVED', label: 'Approved' },
  { value: 'PAID', label: 'Paid' },
  { value: 'REJECTED', label: 'Rejected' },
];

const EMPTY: Record<Filter, string> = {
  OPEN: 'No open claims. Claims appear here when a distributor submits one in the app.',
  SUBMITTED: 'No submitted claims.',
  UNDER_REVIEW: 'No claims under review.',
  APPROVED: 'No approved claims waiting for payment.',
  PAID: 'No paid claims yet.',
  REJECTED: 'No rejected claims.',
};

const TONE: Record<ClaimStatus, Tone> = {
  SUBMITTED: 'amber',
  UNDER_REVIEW: 'amber',
  APPROVED: 'amber',
  PAID: 'green',
  REJECTED: 'red',
};

type Action = 'review' | 'approve' | 'pay' | 'reject';

/** What app.transition_claim allows from each status. PAID and REJECTED are final. */
const ALLOWED: Record<ClaimStatus, Action[]> = {
  SUBMITTED: ['review', 'approve', 'pay', 'reject'],
  UNDER_REVIEW: ['approve', 'pay', 'reject'],
  APPROVED: ['pay', 'reject'],
  PAID: [],
  REJECTED: [],
};

/** admin_pay_claim and admin_reject_claim limits. */
const NOTES_MAX = 200;
const REASON_MAX = 300;

function StatusBadge({ status }: { status: ClaimStatus }) {
  return <Badge tone={TONE[status]}>{label(status)}</Badge>;
}

const COLUMNS: Column<ClaimRow>[] = [
  { header: 'Claim', cell: (c) => <span className="mono">{c.id}</span> },
  {
    header: 'Distributor',
    cell: (c) => (
      <>
        <div>{c.distributor.name}</div>
        <div className="muted">{[c.distributor.businessName, c.distributor.publicId].filter(Boolean).join(' · ')}</div>
      </>
    ),
  },
  { header: 'Points', cell: (c) => num(c.points), align: 'right' },
  { header: 'Amount', cell: (c) => inr(c.amountInr), align: 'right' },
  { header: 'Status', cell: (c) => <StatusBadge status={c.status} /> },
  { header: 'Submitted', cell: (c) => <span className="nowrap">{dateTime(c.createdAt)}</span> },
];

/** What the admin wrote when marking it paid; claims paid before ADR-0014 have a UTR instead. */
function PaymentNote({ c }: { c: { notes?: string; paymentRef?: string } }) {
  if (!c.notes && !c.paymentRef) return <span className="muted">—</span>;
  return (
    <>
      {c.notes ? <div className="note-text">{c.notes}</div> : null}
      {c.paymentRef ? <div className="muted">UTR <span className="mono">{c.paymentRef}</span></div> : null}
    </>
  );
}

/** The Paid tab also shows when it was paid and the admin's notes. */
const PAID_COLUMNS: Column<ClaimRow>[] = [
  { header: 'Paid', cell: (c) => <span className="nowrap">{date(c.paidAt)}</span> },
  { header: 'Notes', cell: (c) => <PaymentNote c={c} /> },
];
/** "Ravi Gupta (Gupta Distributors)", or just the name. */
function distributorName(c: ClaimRow): string {
  const d = c.distributor;
  return d.businessName ? `${d.name} (${d.businessName})` : d.name;
}

export function ClaimsPage() {
  const [filter, setFilter] = useState<Filter>('OPEN');
  const [selected, setSelected] = useState<ClaimRow | null>(null);
  const toast = useToast();
  const { counts } = useAlerts();
  const list = usePaged(['admin_list_claims', { status: filter }], (cursor) => adminApi.listClaims({ status: filter, cursor }));

  return (
    <>
      <PageHeader
        title="Claims"
        subtitle="Distributors claim cash from Pantan for their points. Open claims are listed oldest first; click one to see the details and act on it."
        actions={
          <Button onClick={() => void list.refetch()} loading={list.isRefetching}>
            Refresh
          </Button>
        }
      />
      <Card>
        <Tabs value={filter} onChange={setFilter} tabs={TABS.map((t) => (t.value === 'OPEN' ? { ...t, count: counts?.claims } : t))} />
        <ErrorBanner error={list.error} onRetry={() => void list.refetch()} />
        {list.data ? (
          <>
            <Table
              rows={list.items}
              columns={filter === 'PAID' ? [...COLUMNS, ...PAID_COLUMNS] : COLUMNS}
              rowKey={(c) => c.id}
              onRowClick={setSelected}
              empty={EMPTY[filter]}
            />
            <LoadMore hasMore={list.hasNextPage} loading={list.isFetchingNextPage} onClick={() => void list.fetchNextPage()} />
          </>
        ) : list.isPending ? (
          <Loading />
        ) : null}
      </Card>
      {selected ? (
        <ClaimDialog
          claim={selected}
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

type Command =
  | { action: 'review'; id: string }
  | { action: 'approve'; id: string }
  | { action: 'pay'; id: string; notes?: string }
  | { action: 'reject'; id: string; reason: string };

function run(c: Command): Promise<unknown> {
  switch (c.action) {
    case 'review':
      return adminApi.reviewClaim({ id: c.id });
    case 'approve':
      return adminApi.approveClaim({ id: c.id });
    case 'pay':
      return adminApi.payClaim({ id: c.id, notes: c.notes });
    case 'reject':
      return adminApi.rejectClaim({ id: c.id, reason: c.reason });
  }
}

/**
 * A claim's details and the actions its status allows. "Mark under review" runs straight away
 * (nothing moves); approving, paying and rejecting each have a confirmation step.
 */
function ClaimDialog({ claim, onClose, onDone }: { claim: ClaimRow; onClose: () => void; onDone: (title: string, detail?: string) => void }) {
  const [step, setStep] = useState<'view' | 'approve' | 'pay' | 'reject'>('view');
  const [notes, setNotes] = useState('');
  const [reason, setReason] = useState('');
  const action = useAction(run);
  const busy = action.isPending;

  const who = distributorName(claim);
  const points = `${num(claim.points)} points`;
  const amount = inr(claim.amountInr);
  const bank = claim.distributor.bankLast4 ? `bank account ending ${claim.distributor.bankLast4}` : 'bank account';
  const allowed = ALLOWED[claim.status];

  const go = (s: typeof step) => {
    action.reset();
    setStep(s);
  };
  const submit = (c: Command, title: string, detail?: string) => action.mutate(c, { onSuccess: () => onDone(title, detail) });

  const back = (
    <Button onClick={() => go('view')} disabled={busy}>
      Back
    </Button>
  );

  let title: string;
  let body: ReactNode;
  let footer: ReactNode;

  if (step === 'approve') {
    title = `Approve claim ${claim.id}?`;
    body = (
      <>
        <p>
          {who} is claiming <strong>{amount}</strong> for {points}.
        </p>
        <p>
          Approving tells them the claim is accepted and payment is on the way; it shows as Approved in their app. No money or
          points move yet: the points stay set aside until you mark the claim paid.
        </p>
      </>
    );
    footer = (
      <>
        {back}
        <Button
          variant="primary"
          loading={busy}
          onClick={() => submit({ action: 'approve', id: claim.id }, `Claim ${claim.id} approved`, 'Mark it paid once the bank transfer is done.')}
        >
          Approve claim
        </Button>
      </>
    );
  } else if (step === 'pay') {
    const note = notes.trim();
    title = `Record payment for ${claim.id}`;
    body = (
      <>
        <Notice tone="amber">
          <span>
            This panel doesn't send money. First pay <strong>{amount}</strong> from Pantan's bank to {who}'s {bank}, then record
            the payment here.
          </span>
        </Notice>
        <Field
          label="Notes (optional)"
          value={notes}
          onChange={setNotes}
          maxLength={NOTES_MAX}
          multiline
          autoFocus
          placeholder="e.g. Paid by NEFT on 17 Dec, ref 4821…"
          hint={`For your records: how and when it was paid. ${notes.length}/${NOTES_MAX} characters.`}
        />
        <p>
          When you confirm, the claim is marked <strong>Paid</strong>. The {points} set aside for it are taken out of their account
          for good, and they get a "Claim Paid" notification. This can't be undone.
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
            submit(
              { action: 'pay', id: claim.id, notes: note || undefined },
              `Claim ${claim.id} marked paid`,
              `${amount} to ${who}. They get a "Claim Paid" notification.`,
            )
          }
        >
          Record payment of {amount}
        </Button>
      </>
    );
  } else if (step === 'reject') {
    const why = reason.trim();
    title = `Reject claim ${claim.id}?`;
    body = (
      <>
        <p>
          {who} is claiming <strong>{amount}</strong> for {points}.
        </p>
        <p>
          Rejecting gives the {points} back to their available balance, so they can claim them again. Pantan pays nothing for this
          claim, and they get a "Claim Rejected" notification. This can't be undone.
        </p>
        <Field
          label="Reason"
          value={reason}
          onChange={setReason}
          maxLength={REASON_MAX}
          required
          multiline
          autoFocus
          hint={`Why the claim is rejected, e.g. the invoice doesn't match. ${reason.length}/${REASON_MAX} characters.`}
        />
      </>
    );
    footer = (
      <>
        {back}
        <Button
          variant="danger"
          loading={busy}
          disabled={!why}
          onClick={() => submit({ action: 'reject', id: claim.id, reason: why }, `Claim ${claim.id} rejected`, `${points} went back to ${who}.`)}
        >
          Reject claim
        </Button>
      </>
    );
  } else {
    title = `Claim ${claim.id}`;
    body = <ClaimDetails claim={claim} />;
    footer = (
      <>
        <Button onClick={onClose} disabled={busy}>
          Close
        </Button>
        {allowed.includes('reject') ? (
          <Button variant="danger" onClick={() => go('reject')} disabled={busy}>
            Reject
          </Button>
        ) : null}
        {/* Kept simple for the owner: a claim is either paid or rejected. The optional
            "under review" and "approved" steps are left out of the panel. */}
        {allowed.includes('pay') ? (
          <Button variant="primary" onClick={() => go('pay')} disabled={busy}>
            Mark paid
          </Button>
        ) : null}
      </>
    );
  }

  return (
    <Dialog
      open
      title={title}
      wide={step === 'view'}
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

/** What has happened to the claim's points so far, per app.transition_claim. */
function pointsNote(c: ClaimRow): string {
  const points = `${num(c.points)} points`;
  switch (c.status) {
    case 'PAID':
      return `Pantan paid this claim, and the ${points} were taken out of the distributor's account.`;
    case 'REJECTED':
      return `This claim was rejected, and the ${points} went back to the distributor's balance.`;
    default:
      return `The ${points} are set aside from the distributor's balance. They're taken out for good when you mark the claim paid, or given back if you reject it.`;
  }
}

function ClaimDetails({ claim }: { claim: ClaimRow }) {
  const d = claim.distributor;
  const timeline: [string, ReactNode][] = [['Submitted', dateTime(claim.createdAt)]];
  if (claim.reviewedAt) timeline.push(['Last reviewed', dateTime(claim.reviewedAt)]);
  if (claim.paidAt) timeline.push(['Paid', dateTime(claim.paidAt)]);
  if (claim.notes) timeline.push(['Notes', <span className="note-text">{claim.notes}</span>]);
  if (claim.paymentRef) timeline.push(['UTR', <span className="mono">{claim.paymentRef}</span>]);
  if (claim.rejectReason) timeline.push(['Reason for rejecting', claim.rejectReason]);

  return (
    <>
      <h3 className="claims-section">Distributor</h3>
      <Details
        rows={[
          ['Name', d.name],
          ['Business', d.businessName],
          ['Distributor ID', <span className="mono">{d.publicId}</span>],
          ['Mobile', d.mobile],
          ['City', d.city],
          ['GSTIN', d.gstin ? <span className="mono">{d.gstin}</span> : undefined],
          ['Bank account', d.bankLast4 ? `Ending ${d.bankLast4}` : undefined],
        ]}
      />
      <h3 className="claims-section">Amount</h3>
      <Details
        rows={[
          ['Status', <StatusBadge status={claim.status} />],
          ['Points', num(claim.points)],
          ['Amount', inr(claim.amountInr)],
        ]}
      />
      <p className="muted">{pointsNote(claim)}</p>
      <h3 className="claims-section">Timeline</h3>
      <Details rows={timeline} />
      <h3 className="claims-section">Invoice</h3>
      {claim.invoice ? <Invoice invoice={claim.invoice} /> : <p className="muted">No invoice attached.</p>}
    </>
  );
}

/**
 * Opens the invoice in a new tab through a short-lived signed link. The tab is opened during the
 * click (so pop-up blockers allow it) and pointed at the link once it arrives.
 */
function Invoice({ invoice }: { invoice: NonNullable<ClaimRow['invoice']> }) {
  const [opening, setOpening] = useState(false);
  const [error, setError] = useState<unknown>(null);

  const open = async () => {
    setError(null);
    const tab = window.open('', '_blank');
    if (!tab) {
      setError(new Error('The browser blocked the new tab. Allow pop-ups for this site and try again.'));
      return;
    }
    tab.opener = null;
    setOpening(true);
    try {
      tab.location.href = await invoiceUrl(invoice.path);
    } catch (e) {
      tab.close();
      setError(e);
    } finally {
      setOpening(false);
    }
  };

  return (
    <>
      <div className="claims-invoice">
        <span>{invoice.name}</span>
        <Button small onClick={() => void open()} loading={opening}>
          View invoice
        </Button>
      </div>
      <ErrorBanner error={error} />
    </>
  );
}
