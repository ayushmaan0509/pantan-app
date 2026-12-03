import './Disputes.css';

import { type ReactNode, useState } from 'react';

import { useAction, usePaged } from '@/api/hooks';
import { adminApi } from '@/api/ops';
import type { DisputeRow, Party } from '@/api/types';
import { dateTime, inr, label, num } from '@/lib/format';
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
} from '@/ui';

type Filter = 'DISPUTED' | 'RESOLVED';
type Side = 'RECEIVER' | 'REDEEMER';

const TABS: { value: Filter; label: string }[] = [
  { value: 'DISPUTED', label: 'Open' },
  { value: 'RESOLVED', label: 'Resolved' },
];

const EMPTY: Record<Filter, string> = {
  DISPUTED: 'No open disputes.',
  RESOLVED: 'No resolved disputes yet.',
};

const KIND: Record<DisputeRow['kind'], string> = {
  E2D: 'Electrician → Dealer',
  D2S: 'Dealer → Distributor',
};

/**
 * Warn when the redeemer has this many reported cancellations. Only a warning: fraud thresholds
 * and actions aren't decided yet (reward rule 16).
 */
const REPEAT_REPORTS = 3;

/** admin_resolve_dispute accepts a note of up to 300 characters. */
const NOTE_MAX = 300;

/** "Ravi Gupta (Gupta Electricals)", or just the name. */
function who(p: Party): string {
  return p.businessName ? `${p.name} (${p.businessName})` : p.name;
}

/** 9876543210 → "+91 98765 43210". */
function phone(mobile: string): string {
  return `+91 ${mobile.slice(0, 5)} ${mobile.slice(5)}`;
}

function PartyCell({ p }: { p: Party }) {
  return (
    <>
      <div>{p.name}</div>
      <div className="muted">{[p.businessName, p.publicId].filter(Boolean).join(' · ')}</div>
    </>
  );
}

function Outcome({ d }: { d: DisputeRow }) {
  if (!d.resolution) return <>—</>;
  const toReceiver = d.resolution === 'RECEIVER';
  return (
    <>
      <Badge tone="blue">{toReceiver ? 'Points to receiver' : 'Points back to redeemer'}</Badge>
      <div className="muted">{toReceiver ? d.receiver.name : d.redeemer.name}</div>
    </>
  );
}

const COLUMNS: Column<DisputeRow>[] = [
  { header: 'ID', cell: (d) => <span className="mono">{d.id}</span> },
  { header: 'Type', cell: (d) => KIND[d.kind] },
  { header: 'Redeemer', cell: (d) => <PartyCell p={d.redeemer} /> },
  { header: 'Receiver', cell: (d) => <PartyCell p={d.receiver} /> },
  { header: 'Points', cell: (d) => num(d.points), align: 'right' },
  { header: 'Amount', cell: (d) => inr(d.amountInr), align: 'right' },
  { header: 'Reported', cell: (d) => dateTime(d.reportedAt) },
];

const OUTCOME_COLUMN: Column<DisputeRow> = { header: 'Outcome', cell: (d) => <Outcome d={d} /> };

export function DisputesPage() {
  const [filter, setFilter] = useState<Filter>('DISPUTED');
  const [selected, setSelected] = useState<DisputeRow | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const list = usePaged(['admin_list_disputes', { state: filter }], (cursor) => adminApi.listDisputes({ state: filter, cursor }));

  return (
    <>
      <PageHeader
        title="Disputes"
        subtitle="A redeemer cancelled a redemption, which means they say they didn't get the cash, but the receiver reported that they handed it over. The points stay frozen until you decide who gets them. Open disputes are listed oldest first."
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
        <Tabs value={filter} onChange={setFilter} tabs={TABS} />
        <ErrorBanner error={list.error} onRetry={() => void list.refetch()} />
        {list.data ? (
          <>
            <Table
              rows={list.items}
              columns={filter === 'RESOLVED' ? [...COLUMNS, OUTCOME_COLUMN] : COLUMNS}
              rowKey={(d) => d.id}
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
        <DisputeDialog
          dispute={selected}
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

/**
 * Both parties, the timeline and, for an open dispute, the decision: pick who gets the points,
 * write a note, then confirm on a second step.
 */
function DisputeDialog({ dispute, onClose, onDone }: { dispute: DisputeRow; onClose: () => void; onDone: (message: string) => void }) {
  const [step, setStep] = useState<'view' | 'confirm'>('view');
  const [to, setTo] = useState<Side | null>(null);
  const [note, setNote] = useState('');
  const action = useAction(adminApi.resolveDispute);
  const busy = action.isPending;

  const redeemer = who(dispute.redeemer);
  const receiver = who(dispute.receiver);
  const points = `${num(dispute.points)} points`;
  const cash = inr(dispute.amountInr);
  const why = note.trim();

  const go = (s: 'view' | 'confirm') => {
    action.reset();
    setStep(s);
  };

  let title: string;
  let body: ReactNode;
  let footer: ReactNode;

  if (step === 'confirm' && to) {
    const toReceiver = to === 'RECEIVER';
    title = 'Confirm your decision';
    body = (
      <>
        <p className="disputes-decision">
          {toReceiver ? `Give ${points} (${cash}) to ${receiver}` : `Return ${points} (${cash}) to ${redeemer}`}
        </p>
        <p>
          {toReceiver
            ? `You're deciding that ${receiver} did hand over the cash. The points are added to ${receiver}'s balance, and ${redeemer} doesn't get them back.`
            : `You're deciding that ${redeemer} did not get the cash. The points go back into ${redeemer}'s available balance, and ${receiver} gets no points.`}
        </p>
        <div className="field-label">Your note</div>
        <div className="disputes-note">{why}</div>
        <p>Both people get a notification in the app. This can't be undone.</p>
      </>
    );
    footer = (
      <>
        <Button onClick={() => go('view')} disabled={busy}>
          Back
        </Button>
        <Button
          variant="primary"
          loading={busy}
          onClick={() =>
            action.mutate(
              { id: dispute.id, to, note: why },
              {
                onSuccess: () =>
                  onDone(`Dispute ${dispute.id} resolved: ${points} went ${toReceiver ? `to ${receiver}` : `back to ${redeemer}`}.`),
              },
            )
          }
        >
          {toReceiver ? `Give points to ${dispute.receiver.name}` : `Return points to ${dispute.redeemer.name}`}
        </Button>
      </>
    );
  } else {
    const open = dispute.state === 'DISPUTED';
    title = `Dispute ${dispute.id}`;
    body = (
      <>
        <DisputeDetails dispute={dispute} />
        {open ? (
          <>
            <h3 className="disputes-section">Your decision</h3>
            <p>Call both people before you decide. Who gets the {points}?</p>
            <Choice checked={to === 'RECEIVER'} onSelect={() => setTo('RECEIVER')} title={`${receiver} gave the cash`}>
              The {points} go to {receiver}. {redeemer} doesn't get them back.
            </Choice>
            <Choice checked={to === 'REDEEMER'} onSelect={() => setTo('REDEEMER')} title={`${redeemer} did not get the cash`}>
              The {points} go back to {redeemer}'s balance. {receiver} gets no points.
            </Choice>
            <Field
              label="Note"
              value={note}
              onChange={setNote}
              maxLength={NOTE_MAX}
              required
              multiline
              hint={`Why you decided this, e.g. what each person told you. Saved in the activity log. ${note.length}/${NOTE_MAX} characters.`}
            />
          </>
        ) : null}
      </>
    );
    footer = open ? (
      <>
        <Button onClick={onClose}>Close</Button>
        <Button variant="primary" disabled={!to || !why} onClick={() => go('confirm')}>
          Continue
        </Button>
      </>
    ) : (
      <Button onClick={onClose}>Close</Button>
    );
  }

  return (
    <Dialog
      open
      wide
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
    ['Role', label(p.role)],
    ['ID', <span className="mono">{p.publicId}</span>],
    ['Mobile', <a href={`tel:+91${p.mobile}`}>{phone(p.mobile)}</a>],
    ['City', p.city],
  ];
}

function DisputeDetails({ dispute: d }: { dispute: DisputeRow }) {
  const redeemer = who(d.redeemer);
  const receiver = who(d.receiver);
  const points = `${num(d.points)} points`;
  const cash = inr(d.amountInr);

  const redemption: [string, ReactNode][] = [
    ['Type', KIND[d.kind]],
    ['Points', num(d.points)],
    ['Cash amount', cash],
    ['Started', dateTime(d.createdAt)],
    ['Cancelled by redeemer', dateTime(d.cancelledAt)],
    ['Reported by receiver', dateTime(d.reportedAt)],
  ];
  if (d.resolvedAt) redemption.push(['Resolved', dateTime(d.resolvedAt)]);
  if (d.resolution) redemption.push(['Outcome', <Outcome d={d} />]);

  return (
    <>
      <p>
        {redeemer} started redeeming {points} ({cash}) with {receiver}, then cancelled, saying they didn't get the cash.{' '}
        {receiver} reported that they did hand it over.{' '}
        {d.resolution === 'RECEIVER'
          ? `Pantan decided the cash was given: the points went to ${receiver}.`
          : d.resolution === 'REDEEMER'
            ? `Pantan decided the cash wasn't given: the points went back to ${redeemer}.`
            : 'The points are frozen until you decide.'}
      </p>
      {d.redeemer.reportedCancels >= REPEAT_REPORTS ? (
        <Notice tone="amber">
          <span>
            <strong>Check carefully:</strong> {redeemer} has had {num(d.redeemer.reportedCancels)} cancelled redemptions reported
            against them, including this one.
          </span>
        </Notice>
      ) : null}
      <h3 className="disputes-section">Redeemer (cashing out points)</h3>
      <Details rows={[...partyRows(d.redeemer), ['Cancellations reported against them', num(d.redeemer.reportedCancels)]]} />
      <h3 className="disputes-section">Receiver (says they handed over the cash)</h3>
      <Details rows={partyRows(d.receiver)} />
      <h3 className="disputes-section">Redemption</h3>
      <Details rows={redemption} />
    </>
  );
}

function Choice({ checked, onSelect, title, children }: { checked: boolean; onSelect: () => void; title: string; children: ReactNode }) {
  return (
    <label className={checked ? 'disputes-choice selected' : 'disputes-choice'}>
      <input type="radio" name="dispute-resolve-to" checked={checked} onChange={onSelect} />
      <span>
        <span className="disputes-choice-title">{title}</span>
        <span className="disputes-choice-text">{children}</span>
      </span>
    </label>
  );
}
