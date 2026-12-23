import { Link, useSearchParams } from 'react-router-dom';

import { usePaged } from '@/api/hooks';
import { adminApi } from '@/api/ops';
import type { AuditRow } from '@/api/types';
import { AUDIT_GROUPS, type AuditGroup, describeAudit, legalDocLabel } from '@/lib/audit';
import { flagLabel } from '@/lib/flags';
import { dateTime, inr, label, num } from '@/lib/format';
import { kindLabel } from '@/lib/kinds';
import { Badge, Card, type Column, ErrorBanner, LoadMore, Loading, PageHeader, Select, Table } from '@/ui';

/**
 * Activity log (ADR-0011 §5): every admin action, newest first, with who did it and whether it
 * worked. Opening a QR print sheet is recorded too, because it reveals the codes.
 *
 * The "Show" filter works on the actions loaded so far (admin_list_audit has no filter); Load more
 * reaches further back.
 */

/** The arguments worth showing, in this order, with their labels. */
const ARGS: [key: string, label: string][] = [
  ['id', 'ID'],
  ['applicationId', 'Application'],
  ['requestId', 'Request'],
  ['key', 'Switch'],
  ['enabled', 'Now'],
  ['action', 'Action'],
  ['confirm', 'User'],
  ['productId', 'Product'],
  ['categoryId', 'Group'],
  ['groupId', 'Group'],
  ['batchId', 'Batch'],
  ['name', 'Name'],
  ['title', 'Title'],
  ['label', 'Label'],
  ['category', 'Category'],
  ['series', 'Series'],
  ['kind', 'Picture'],
  ['keywords', 'Search words'],
  ['visible', 'Shown'],
  ['points', 'Points'],
  ['dealerPoints', 'Dealer points'],
  ['mrp', 'MRP'],
  ['earnsPoints', 'Earns points'],
  ['active', 'Active'],
  ['link', 'Opens'],
  ['startsAt', 'From'],
  ['endsAt', 'Until'],
  ['path', 'File'],
  ['imagePath', 'Picture'],
  ['pages', 'Pages'],
  ['sizeMb', 'Size'],
  ['ids', 'New order'],
  ['count', 'Boxes'],
  ['notes', 'Notes'],
  ['paymentRef', 'UTR'],
  ['to', 'Points to'],
  ['reason', 'Reason'],
  ['note', 'Note'],
  ['phone', 'Phone'],
  ['whatsapp', 'WhatsApp'],
  ['email', 'Email'],
  ['hours', 'Hours'],
  ['items', 'Questions'],
];

/** Longer reasons and notes are cut to this many characters in the table; hover shows them whole. */
const SHORT_TEXT = 80;

function argText(key: string, value: unknown, max: number): string {
  if (value === null) return 'cleared';
  if (typeof value === 'boolean') return value ? 'on' : 'off';
  if (typeof value === 'number') return key === 'mrp' ? inr(value) : key === 'sizeMb' ? `${value} MB` : num(value);
  let text: string;
  if (typeof value === 'string') {
    if (key === 'to' || key === 'action') text = label(value);
    else if (key === 'key') text = legalDocLabel(value) ?? flagLabel(value);
    else if (key === 'kind') text = kindLabel(value);
    else if (key === 'groupId' && value === 'all') text = 'All products';
    else if (key === 'startsAt' || key === 'endsAt') text = dateTime(value);
    else text = value;
  } else if (Array.isArray(value)) {
    text = value.every((v) => typeof v === 'string') ? value.join(', ') : `${num(value.length)} items`;
  } else if (key === 'link' && typeof value === 'object' && 'type' in value) {
    const link = value as { type: unknown; id?: unknown };
    text = link.type === 'NONE' ? 'nothing' : `${label(String(link.type))}${link.id ? ` ${String(link.id)}` : ''}`;
  } else {
    text = JSON.stringify(value);
  }
  return text.length > max ? `${text.slice(0, max)}…` : text;
}

/** e.g. "Group: switches · Points: 25". */
function details(args: Record<string, unknown>, max = Infinity): string {
  return ARGS.filter(([key]) => key in args)
    .map(([key, name]) => `${key === 'key' && legalDocLabel(args.key) ? 'Page' : name}: ${argText(key, args[key], max)}`)
    .join(' · ');
}

const COLUMNS: Column<AuditRow>[] = [
  { header: 'Time', cell: (r) => <span className="nowrap">{dateTime(r.at)}</span> },
  { header: 'Admin', cell: (r) => r.adminEmail },
  { header: 'Action', cell: (r) => describeAudit(r.op, r.args ?? {}).text },
  {
    header: 'Details',
    cell: (r) => {
      const args = r.args ?? {};
      const text = details(args, SHORT_TEXT);
      const uid = typeof args.uid === 'string' ? args.uid : undefined;
      return (
        <>
          {text ? <span title={details(args)}>{text}</span> : uid ? null : '—'}
          {uid ? (
            <>
              {text ? ' · ' : null}
              <Link to={`/users/${uid}`}>Open user</Link>
            </>
          ) : null}
        </>
      );
    },
  },
  {
    header: 'Outcome',
    cell: (r) => (r.outcome === 'ok' ? <Badge tone="green">OK</Badge> : <Badge tone="red">{r.outcome}</Badge>),
  },
];

export function ActivityPage() {
  const list = usePaged(['admin_list_audit', {}], (cursor) => adminApi.listAudit({ cursor }));
  const [params, setParams] = useSearchParams();
  const group = (AUDIT_GROUPS.find((g) => g.value === params.get('show'))?.value ?? '') as AuditGroup | '';
  const failedOnly = params.get('failed') === '1';
  const rows = list.items.filter(
    (r) => (!group || describeAudit(r.op, r.args ?? {}).group === group) && (!failedOnly || r.outcome !== 'ok'),
  );
  const filtered = group !== '' || failedOnly;
  const set = (key: 'show' | 'failed', value: string) =>
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        if (value) next.set(key, value);
        else next.delete(key);
        return next;
      },
      { replace: true },
    );

  return (
    <>
      <PageHeader title="Activity log" subtitle="What admins did in this panel, newest first, and whether it worked." />
      <Card>
        <div className="toolbar">
          <Select label="Show" value={group} onChange={(v) => set('show', v)} options={AUDIT_GROUPS} />
          <label className="field">
            <span className="field-label">Outcome</span>
            <select value={failedOnly ? '1' : ''} onChange={(e) => set('failed', e.target.value)}>
              <option value="">All outcomes</option>
              <option value="1">Failed only</option>
            </select>
          </label>
          {filtered && list.data ? (
            <span className="muted" style={{ alignSelf: 'center', marginTop: 18 }}>
              {num(rows.length)} of the {num(list.items.length)} actions loaded{list.hasNextPage ? '. Load more to look further back.' : '.'}
            </span>
          ) : null}
        </div>
        <ErrorBanner error={list.error} onRetry={() => void list.refetch()} />
        {list.isPending ? (
          <Loading />
        ) : list.isError && list.items.length === 0 ? null : (
          <>
            <Table
              rows={rows}
              columns={COLUMNS}
              rowKey={(r) => String(r.id)}
              empty={filtered ? 'None of the actions loaded so far match. Load more to look further back.' : 'No admin actions yet.'}
            />
            <LoadMore hasMore={list.hasNextPage} loading={list.isFetchingNextPage} onClick={() => void list.fetchNextPage()} />
          </>
        )}
      </Card>
    </>
  );
}
