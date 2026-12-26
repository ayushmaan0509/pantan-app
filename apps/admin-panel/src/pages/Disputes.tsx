import './Disputes.css';

import { useQuery } from '@tanstack/react-query';
import { type ReactNode, useEffect, useRef, useState } from 'react';

import { useAlerts } from '@/alerts/AlertsProvider';
import { useAction, usePaged } from '@/api/hooks';
import { adminApi } from '@/api/ops';
import type { DisputeMessage, DisputeRow, Party } from '@/api/types';
import { dateTime, inr, label, num } from '@/lib/format';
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
  LoadMore,
  Loading,
  Notice,
  PageHeader,
  Table,
  Tabs,
  useToast,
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

/** admin_post_dispute_message: 1–500 characters (ADR-0023). */
const MESSAGE_MAX = 500;

/** How often an open dispute's thread is refreshed while its dialog is open. */
const THREAD_POLL_MS = 20_000;

/**
 * How the dispute arose. ADR-0014: after the receiver tapped Give cash, the redeemer said the cash
 * never came (disputedBy REDEEMER). Before ADR-0014 (and for redemptions cancelled then): the
 * redeemer cancelled, and the receiver reported he had paid (disputedBy RECEIVER, or absent).
 */
function newPath(d: DisputeRow): boolean {
  return d.disputedBy === 'REDEEMER';
}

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

/** ADR-0023: how many messages, when the last came, and "New reply" when a person wrote last. */
function MessagesCell({ d }: { d: DisputeRow }) {
  if (!d.messageCount) return <span className="muted">—</span>;
  const reply = d.lastMessageBy === 'REDEEMER' || d.lastMessageBy === 'RECEIVER';
  return (
    <>
      <div>
        {num(d.messageCount)} {reply ? <Badge tone="red">New reply</Badge> : null}
      </div>
      <div className="muted nowrap">{dateTime(d.lastMessageAt)}</div>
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
  { header: 'What happened', cell: (d) => (newPath(d) ? 'Cash not received' : 'Cancelled after paying') },
  { header: 'Raised', cell: (d) => <span className="nowrap">{dateTime(d.reportedAt)}</span> },
  { header: 'Messages', cell: (d) => <MessagesCell d={d} /> },
];

const OUTCOME_COLUMN: Column<DisputeRow> = { header: 'Outcome', cell: (d) => <Outcome d={d} /> };

export function DisputesPage() {
  const [filter, setFilter] = useState<Filter>('DISPUTED');
  const [selected, setSelected] = useState<DisputeRow | null>(null);
  const toast = useToast();
  const { counts } = useAlerts();
  const list = usePaged(['admin_list_disputes', { state: filter }], (cursor) => adminApi.listDisputes({ state: filter, cursor }));

  return (
    <>
      <PageHeader
        title="Disputes"
        subtitle="The person cashing out (the redeemer) and the one handing over cash (the receiver) disagree about whether the cash was paid. The points stay frozen until you decide who gets them. Open disputes are listed oldest first."
        actions={
          <Button onClick={() => void list.refetch()} loading={list.isRefetching}>
            Refresh
          </Button>
        }
      />
      <Card>
        <Tabs value={filter} onChange={setFilter} tabs={TABS.map((t) => (t.value === 'DISPUTED' ? { ...t, count: counts?.disputes } : t))} />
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
          onDone={(title, detail) => {
            setSelected(null);
            toast.success(title, detail);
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
function DisputeDialog({ dispute, onClose, onDone }: { dispute: DisputeRow; onClose: () => void; onDone: (title: string, detail?: string) => void }) {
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
        <div className="field-label">Your note (both people see it in the messages)</div>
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
                  onDone(`Dispute ${dispute.id} resolved`, `${points} went ${toReceiver ? `to ${receiver}` : `back to ${redeemer}`}. Both were notified.`),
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
        <DisputeThreadView dispute={dispute} />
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
              hint={`Why you decided this. Both people see this note in the dispute's messages, after the decision. ${note.length}/${NOTE_MAX} characters.`}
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
    [idLabel(p.role), <span className="mono">{p.publicId}</span>],
    ['Mobile', <a href={`tel:+91${p.mobile}`}>{phone(p.mobile)}</a>],
    ['City', p.city],
  ];
}

function DisputeDetails({ dispute: d }: { dispute: DisputeRow }) {
  const redeemer = who(d.redeemer);
  const receiver = who(d.receiver);
  const points = `${num(d.points)} points`;
  const cash = inr(d.amountInr);

  const fresh = newPath(d);
  const redemption: [string, ReactNode][] = [
    ['Type', KIND[d.kind]],
    ['Points', num(d.points)],
    ['Cash amount', cash],
    ['Started', dateTime(d.createdAt)],
  ];
  if (d.cashGivenAt) redemption.push(['Receiver tapped Give cash', dateTime(d.cashGivenAt)]);
  if (d.cancelledAt) redemption.push(['Cancelled by redeemer', dateTime(d.cancelledAt)]);
  redemption.push([fresh ? 'Redeemer said cash not received' : 'Reported by receiver', dateTime(d.reportedAt)]);
  if (d.resolvedAt) redemption.push(['Resolved', dateTime(d.resolvedAt)]);
  if (d.resolution) redemption.push(['Outcome', <Outcome d={d} />]);

  return (
    <>
      <p>
        {fresh ? (
          <>
            {redeemer} started redeeming {points} ({cash}) with {receiver}. {receiver} tapped Give cash, but {redeemer} then said the cash
            wasn't received.{' '}
          </>
        ) : (
          <>
            {redeemer} started redeeming {points} ({cash}) with {receiver}, then cancelled, saying they didn't get the cash. {receiver}{' '}
            reported that they did hand it over.{' '}
          </>
        )}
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

// ------------------------------------------------------------------ the thread (ADR-0023)

/** "Electrician", "Dealer" or "Distributor" for a person; "Pantan" for an admin. */
function authorLabel(m: DisputeMessage): string {
  if (m.author === 'ADMIN' || !m.by) return 'Pantan';
  return label(m.by.role);
}

/**
 * The dispute's messages, chat-style and oldest first: the redeemer's and the receiver's on the
 * left (each labelled with role and name), Pantan's on the right, the decision highlighted.
 * Refreshes every 20 s while the dispute is open. The reply box works open or resolved; both people
 * get it as an alert and a push.
 */
function DisputeThreadView({ dispute }: { dispute: DisputeRow }) {
  const open = dispute.state === 'DISPUTED';
  const thread = useQuery({
    queryKey: ['admin_list_dispute_messages', { id: dispute.id }],
    queryFn: () => adminApi.listDisputeMessages({ id: dispute.id }),
    refetchInterval: open ? THREAD_POLL_MS : false,
  });
  const [body, setBody] = useState('');
  const send = useAction(adminApi.postDisputeMessage, () => setBody(''));
  const text = body.trim();
  const messages = thread.data?.messages ?? [];
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => {
    end.current?.scrollIntoView({ block: 'nearest' });
  }, [messages.length]);

  return (
    <>
      <h3 className="disputes-section">Messages</h3>
      <ErrorBanner error={thread.error} onRetry={() => void thread.refetch()} />
      {thread.data ? (
        <div className="disputes-thread" aria-live="polite">
          {messages.length === 0 ? (
            <p className="muted disputes-thread-empty">No messages yet. Write to both people below; they see it in the app as a message from Pantan.</p>
          ) : (
            messages.map((m) => <Bubble key={m.id} m={m} />)
          )}
          <div ref={end} />
        </div>
      ) : thread.isPending ? (
        <Loading />
      ) : null}
      <Field
        label="Reply to both people"
        value={body}
        onChange={setBody}
        maxLength={MESSAGE_MAX}
        multiline
        hint={`They see it as a message from Pantan, with an alert and a push. ${body.length}/${MESSAGE_MAX} characters.`}
      />
      <div className="disputes-send">
        <Button
          variant="primary"
          disabled={!text}
          loading={send.isPending}
          onClick={() => send.mutate({ id: dispute.id, body: text })}
        >
          Send message
        </Button>
      </div>
      <ErrorBanner error={send.error} />
    </>
  );
}

function Bubble({ m }: { m: DisputeMessage }) {
  const pantan = m.author === 'ADMIN';
  const decision = m.kind === 'DECISION';
  const cls = ['disputes-bubble', pantan ? 'pantan' : 'party', decision ? 'decision' : ''].filter(Boolean).join(' ');
  const author = pantan
    ? `Pantan${m.adminEmail ? ` · ${m.adminEmail}` : ''}`
    : `${authorLabel(m)} · ${m.by ? who(m.by) : ''}${m.author === 'REDEEMER' ? ' (redeemer)' : ' (receiver)'}`;
  return (
    <div className={cls}>
      <div className="disputes-bubble-head">
        <span className="disputes-bubble-who">{decision ? `Decision · ${author}` : author}</span>
        <span className="muted nowrap">{dateTime(m.createdAt)}</span>
      </div>
      <div className="disputes-bubble-body">{m.body}</div>
    </div>
  );
}
