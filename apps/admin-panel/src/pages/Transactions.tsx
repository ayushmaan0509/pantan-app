import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';

import { usePaged } from '@/api/hooks';
import { adminApi } from '@/api/ops';
import type { Role, TransactionKind, TransactionRow } from '@/api/types';
import { dateTime, istDayEnd, istDayStart, istToday, label } from '@/lib/format';
import { Badge, Button, Card, type Column, Delta, ErrorBanner, Field, LoadMore, Loading, PageHeader, Select, Table, type Tone } from '@/ui';

/**
 * Transactions (ADR-0014 §6): points movements, newest first: product and box scans, both
 * sides of cash redemptions, dispute decisions, claims to Pantan and bonuses. Gift redemptions
 * aren't here (ADR-0022): they're on the Gifts page. Filter by type, the
 * person's role, a date range (India time) and a search. A row opens the person's page.
 *
 * The filters live in the URL (?type=…&role=…&from=…&to=…&q=…), so Back returns to the same list
 * and a user's page can link here with ?q=<their ID>.
 */

const TYPE_OPTIONS: { value: TransactionKind | ''; label: string }[] = [
  { value: '', label: 'All types' },
  { value: 'PRODUCT_SCAN', label: 'Product scans (electricians)' },
  { value: 'BOX_SCAN', label: 'Box scans (dealers)' },
  { value: 'CASH_REDEMPTION', label: 'Cash redemptions' },
  { value: 'DISPUTE_RESOLUTION', label: 'Dispute decisions' },
  { value: 'CLAIM', label: 'Claims to Pantan' },
  { value: 'BONUS', label: 'Bonuses' },
];

const ROLE_OPTIONS: { value: Role | ''; label: string }[] = [
  { value: '', label: 'All roles' },
  { value: 'ELECTRICIAN', label: 'Electricians' },
  { value: 'DEALER', label: 'Dealers' },
  { value: 'DISTRIBUTOR', label: 'Distributors' },
];

const KIND: Record<TransactionKind, [text: string, tone: Tone]> = {
  PRODUCT_SCAN: ['Product scan', 'green'],
  BOX_SCAN: ['Box scan', 'green'],
  CASH_REDEMPTION: ['Cash redemption', 'amber'],
  DISPUTE_RESOLUTION: ['Dispute decision', 'red'],
  CLAIM: ['Claim', 'blue'],
  BONUS: ['Bonus', 'green'],
};

/** Ledger statuses worth flagging; the rest are normal (credited, done…). */
const STATUS: { [status: string]: [text: string, tone: Tone] | undefined } = {
  collecting: ['Collecting cash', 'amber'],
  returning: ['Returning', 'amber'],
  review: ['Under review', 'amber'],
  pending: ['Pending', 'amber'],
  cancelled: ['Cancelled', 'neutral'],
  rejected: ['Rejected', 'red'],
};

const SEARCH_MAX = 60;
const SEARCH_DELAY_MS = 400;
const DATE = /^\d{4}-\d{2}-\d{2}$/;

function pick<T extends string>(v: string | null, options: { value: T }[]): T {
  return options.find((o) => o.value === v)?.value ?? options[0].value;
}

const COLUMNS: Column<TransactionRow>[] = [
  { header: 'Time', cell: (t) => <span className="nowrap">{dateTime(t.createdAt)}</span> },
  {
    header: 'Person',
    cell: (t) => (
      <>
        <Link to={`/users/${t.user.uid}`} onClick={(e) => e.stopPropagation()}>
          {t.user.businessName ?? t.user.name}
        </Link>
        <div className="muted nowrap">
          {label(t.user.role)} · <span className="mono">{t.user.publicId}</span>
        </div>
      </>
    ),
  },
  {
    header: 'Type',
    cell: (t) => {
      const [text, tone] = KIND[t.kind] ?? [label(t.kind), 'neutral'];
      return <Badge tone={tone}>{text}</Badge>;
    },
  },
  {
    header: 'What',
    cell: (t) => {
      const s = t.status ? STATUS[t.status] : undefined;
      const body = (
        <>
          <div>{t.title}</div>
          {t.subtitle ? <div className="muted">{t.subtitle}</div> : null}
        </>
      );
      return (
        <>
          {t.struck ? <s>{body}</s> : body}
          {s ? <Badge tone={s[1]}>{s[0]}</Badge> : null}
        </>
      );
    },
  },
  { header: 'Reference', cell: (t) => (t.refId ? <span className="mono nowrap">{t.refId}</span> : <span className="muted">—</span>) },
  { header: 'Points', align: 'right', cell: (t) => (t.struck ? <s><Delta points={t.points} /></s> : <Delta points={t.points} />) },
];

export function TransactionsPage() {
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const type = pick(params.get('type'), TYPE_OPTIONS);
  const role = pick(params.get('role'), ROLE_OPTIONS);
  const fromDay = DATE.test(params.get('from') ?? '') ? (params.get('from') as string) : '';
  const toDay = DATE.test(params.get('to') ?? '') ? (params.get('to') as string) : '';
  const search = (params.get('q') ?? '').slice(0, SEARCH_MAX);
  const badRange = fromDay !== '' && toDay !== '' && fromDay > toDay;

  const setFilter = useCallback(
    (key: 'type' | 'role' | 'from' | 'to' | 'q', value: string) =>
      setParams(
        (prev) => {
          const next = new URLSearchParams(prev);
          if (value) next.set(key, value);
          else next.delete(key);
          return next;
        },
        { replace: true },
      ),
    [setParams],
  );

  // The search applies on Enter, or once typing pauses (every request counts against usage limits).
  const [typed, setTyped] = useState(search);
  useEffect(() => {
    const q = typed.trim();
    if (q === search) return;
    const timer = setTimeout(() => setFilter('q', q), SEARCH_DELAY_MS);
    return () => clearTimeout(timer);
  }, [typed, search, setFilter]);
  const [shown, setShown] = useState(search);
  if (shown !== search) {
    setShown(search);
    if (typed.trim() !== search) setTyped(search);
  }

  const from = fromDay ? istDayStart(fromDay) : undefined;
  const to = toDay ? istDayEnd(toDay) : undefined;
  const list = usePaged(['admin_list_transactions', { type, role, from, to, search }], (cursor) =>
    adminApi.listTransactions({
      type: type || undefined,
      role: role || undefined,
      from,
      to,
      search: search || undefined,
      cursor,
    }),
    !badRange,
  );
  const filtered = type !== '' || role !== '' || fromDay !== '' || toDay !== '' || search !== '';
  const today = istToday();

  return (
    <>
      <PageHeader
        title="Transactions"
        subtitle="Points movements, newest first: scans, cash redemptions, dispute decisions, claims and bonuses. Gift redemptions are on the Gifts page. Click a row to open the person."
      />
      <Card>
        <form
          className="toolbar"
          onSubmit={(e) => {
            e.preventDefault();
            setFilter('q', typed.trim());
          }}
        >
          <Select label="Type" value={type} onChange={(v) => setFilter('type', v)} options={TYPE_OPTIONS} />
          <Select label="Role" value={role} onChange={(v) => setFilter('role', v)} options={ROLE_OPTIONS} />
          <DateField label="From" value={fromDay} max={toDay || today} onChange={(v) => setFilter('from', v)} />
          <DateField label="To" value={toDay} min={fromDay || undefined} max={today} onChange={(v) => setFilter('to', v)} />
          <div className="grow" style={{ minWidth: 220, maxWidth: 340 }}>
            <Field
              label="Search"
              type="search"
              value={typed}
              onChange={setTyped}
              maxLength={SEARCH_MAX}
              placeholder="Name, shop, ID, mobile, RD-/CL-/PAN- code"
            />
          </div>
          {filtered ? (
            <Button
              variant="ghost"
              onClick={() => {
                setTyped('');
                setParams(new URLSearchParams(), { replace: true });
              }}
            >
              Clear filters
            </Button>
          ) : null}
        </form>
        {fromDay || toDay ? (
          <p className="muted" style={{ marginTop: -6, marginBottom: 12, fontSize: 13 }}>
            Dates are India time; both days are included.
          </p>
        ) : null}

        {badRange ? (
          <div className="banner banner-error">The From date is after the To date.</div>
        ) : (
          <>
            <ErrorBanner error={list.error} onRetry={() => void list.refetch()} />
            {list.isPending ? (
              <Loading />
            ) : list.isError && list.items.length === 0 ? null : (
              <>
                <Table
                  rows={list.items}
                  columns={COLUMNS}
                  rowKey={(t) => t.id}
                  onRowClick={(t) => navigate(`/users/${t.user.uid}`)}
                  empty={filtered ? 'No transactions match these filters.' : 'No points have moved yet.'}
                />
                <LoadMore hasMore={list.hasNextPage} loading={list.isFetchingNextPage} onClick={() => void list.fetchNextPage()} />
              </>
            )}
          </>
        )}
      </Card>
    </>
  );
}

/** A date box (India-time day), clearable. */
function DateField({ label: name, value, min, max, onChange }: { label: string; value: string; min?: string; max?: string; onChange: (v: string) => void }) {
  return (
    <label className="field">
      <span className="field-label">{name}</span>
      <input type="date" value={value} min={min} max={max} onChange={(e) => onChange(e.target.value)} />
    </label>
  );
}
