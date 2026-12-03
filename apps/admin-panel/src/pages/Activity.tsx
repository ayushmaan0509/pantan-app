import { usePaged } from '@/api/hooks';
import { adminApi } from '@/api/ops';
import type { AuditRow } from '@/api/types';
import { flagLabel } from '@/lib/flags';
import { dateTime, inr, label, num } from '@/lib/format';
import { kindLabel } from '@/lib/kinds';
import { Badge, Card, type Column, ErrorBanner, LoadMore, Loading, PageHeader, Table } from '@/ui';

/**
 * Activity log (ADR-0011 §5): every admin action, newest first, with who did it and whether it
 * worked. Opening a QR print sheet is recorded too, because it reveals the codes.
 */

/** Plain names for the operations; anything else falls back to label(op). */
const ACTIONS: { [op: string]: string | undefined } = {
  admin_approve_distributor: 'Approved distributor',
  admin_reject_distributor: 'Rejected distributor application',
  admin_review_claim: 'Marked claim under review',
  admin_approve_claim: 'Approved claim',
  admin_pay_claim: 'Marked claim paid',
  admin_reject_claim: 'Rejected claim',
  admin_resolve_dispute: 'Resolved dispute',
  admin_set_group_points: 'Set group points',
  admin_update_product: 'Updated product',
  admin_create_product: 'Created product',
  admin_create_group: 'Created product group',
  admin_update_group: 'Updated product group',
  admin_reorder_groups: 'Reordered product groups',
  admin_delete_group: 'Deleted product group',
  admin_generate_qr_batch: 'Generated QR batch',
  admin_get_qr_batch: 'Opened QR print sheet',
  admin_void_qr_batch: 'Voided QR batch',
  admin_set_flag: 'Changed feature switch',
  admin_approve_electrician: 'Approved electrician for dealer',
  admin_reject_electrician: 'Rejected electrician for dealer',
  admin_save_banner: 'Saved banner',
  admin_delete_banner: 'Deleted banner',
  admin_reorder_banners: 'Reordered banners',
  admin_set_group_pdf: 'Uploaded catalogue PDF',
  admin_clear_group_pdf: 'Removed catalogue PDF',
  admin_save_brochure: 'Saved brochure',
  admin_delete_brochure: 'Deleted brochure',
};

/** The arguments worth showing, in this order, with their labels. */
const ARGS: [key: string, label: string][] = [
  ['id', 'ID'],
  ['applicationId', 'Application'],
  ['requestId', 'Request'],
  ['key', 'Switch'],
  ['enabled', 'Now'],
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
  ['paymentRef', 'UTR'],
  ['to', 'Points to'],
  ['reason', 'Reason'],
  ['note', 'Note'],
];

/** Longer reasons and notes are cut to this many characters in the table; hover shows them whole. */
const SHORT_TEXT = 80;

function argText(key: string, value: unknown, max: number): string {
  if (value === null) return 'cleared';
  if (typeof value === 'boolean') return value ? 'on' : 'off';
  if (typeof value === 'number') return key === 'mrp' ? inr(value) : key === 'sizeMb' ? `${value} MB` : num(value);
  let text: string;
  if (typeof value === 'string') {
    if (key === 'to') text = label(value);
    else if (key === 'key') text = flagLabel(value);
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
    .map(([key, name]) => `${name}: ${argText(key, args[key], max)}`)
    .join(' · ');
}

const COLUMNS: Column<AuditRow>[] = [
  { header: 'Time', cell: (r) => dateTime(r.at) },
  { header: 'Admin', cell: (r) => r.adminEmail },
  { header: 'Action', cell: (r) => ACTIONS[r.op] ?? label(r.op) },
  {
    header: 'Details',
    cell: (r) => {
      const args = r.args ?? {};
      const text = details(args, SHORT_TEXT);
      return text ? <span title={details(args)}>{text}</span> : '—';
    },
  },
  {
    header: 'Outcome',
    cell: (r) => (r.outcome === 'ok' ? <Badge tone="green">OK</Badge> : <Badge tone="red">{r.outcome}</Badge>),
  },
];

export function ActivityPage() {
  const list = usePaged(['admin_list_audit', {}], (cursor) => adminApi.listAudit({ cursor }));

  return (
    <>
      <PageHeader title="Activity log" subtitle="What admins did in this panel, newest first, and whether it worked." />
      <Card>
        <ErrorBanner error={list.error} onRetry={() => void list.refetch()} />
        {list.isPending ? (
          <Loading />
        ) : list.isError && list.items.length === 0 ? null : (
          <>
            <Table rows={list.items} columns={COLUMNS} rowKey={(r) => String(r.id)} empty="No admin actions yet." />
            <LoadMore hasMore={list.hasNextPage} loading={list.isFetchingNextPage} onClick={() => void list.fetchNextPage()} />
          </>
        )}
      </Card>
    </>
  );
}
