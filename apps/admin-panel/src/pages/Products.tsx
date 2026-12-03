import './Customise.css';

import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { type ReactNode, useState } from 'react';
import { useSearchParams } from 'react-router-dom';

import { useAction, useData } from '@/api/hooks';
import { adminApi } from '@/api/ops';
import type { GroupRow, ProductKind, ProductRow, SetGroupPointsArgs, UpdateGroupArgs } from '@/api/types';
import { inr, num } from '@/lib/format';
import { KIND_OPTIONS, kindLabel } from '@/lib/kinds';
import { earns, MAX_POINTS, parseWhole, pointsText } from '@/lib/points';
import { forgetAndDelete } from '@/lib/uploads';
import {
  Badge,
  Button,
  Card,
  type Column,
  Dialog,
  Empty,
  ErrorBanner,
  Field,
  Icon,
  Loading,
  Notice,
  OrderButtons,
  PageHeader,
  reordered,
  Select,
  Table,
  ToggleField,
  type Tone,
} from '@/ui';

import { ProductDialog } from './ProductEditor';

/**
 * The catalogue and its points (ADR-0010, ADR-0012 §3, ADR-0013). Groups: create, rename, reorder,
 * show or hide, delete when empty, and their default points. Products: create a new model number,
 * edit everything but the model number and QR number, and switch earning or the product off.
 *
 * Electricians earn from the product code inside the box; dealers from the box code on top. Each
 * group has a default for both; a product can override either. A scan credits the points set at
 * the moment it's scanned, so every change applies from the next scan.
 */

/** Every group, plus the chosen group's products. The last result stays on screen while the next group loads. */
function useProductList(groupId: string) {
  return useQuery({
    queryKey: ['admin_list_products', groupId ? { groupId } : {}],
    queryFn: () => adminApi.listProducts(groupId ? { groupId } : {}),
    placeholderData: keepPreviousData,
  });
}

/** Products of the same series next to each other, otherwise in display order. */
function bySeries(products: ProductRow[]): ProductRow[] {
  const series = new Map<string, ProductRow[]>();
  for (const p of products) series.set(p.series ?? '', [...(series.get(p.series ?? '') ?? []), p]);
  return [...series.values()].flat();
}

/** Stops a click on a row's button from also triggering the row's own click. */
function NoRowClick({ children }: { children: ReactNode }) {
  return <span onClick={(e) => e.stopPropagation()}>{children}</span>;
}

function GroupPoints({ points }: { points: number | null }) {
  if (points === null) return <Badge tone="amber">Not set</Badge>;
  return <>{points === 0 ? <span className="muted">0 (earns nothing)</span> : num(points)}</>;
}

/** A product's points: what a scan credits now, and where that number comes from. */
function ProductPoints({ effective, own }: { effective: number | null; own: number | null }) {
  return (
    <>
      {earns(effective) ? <strong>{num(effective)}</strong> : <Badge tone="amber">Doesn't earn</Badge>}
      <div className="muted">{own === null ? 'group default' : `own: ${num(own)}`}</div>
    </>
  );
}

type Done = { text: string; tone: Tone };

export function ProductsPage() {
  const [params, setParams] = useSearchParams();
  const groupId = params.get('group') ?? '';
  const setGroupId = (id: string) => setParams(id ? { group: id } : {}, { replace: true });

  const list = useProductList(groupId);
  const reorder = useAction(adminApi.reorderGroups);
  const [groupDialog, setGroupDialog] = useState<GroupRow | 'new' | null>(null);
  const [pointsGroup, setPointsGroup] = useState<GroupRow | null>(null);
  const [deleting, setDeleting] = useState<GroupRow | null>(null);
  const [product, setProduct] = useState<ProductRow | 'new' | null>(null);
  const [done, setDone] = useState<Done | null>(null);

  const groups = list.data?.groups ?? [];
  const group = groups.find((g) => g.id === groupId);
  const products = list.isPlaceholderData ? undefined : list.data?.products;
  const finish = (text: string, tone: Tone = 'green') => {
    setGroupDialog(null);
    setPointsGroup(null);
    setDeleting(null);
    setProduct(null);
    setDone({ text, tone });
  };

  const groupColumns: Column<GroupRow>[] = [
    {
      header: 'Order',
      width: '76px',
      cell: (g) => {
        const i = groups.indexOf(g);
        return (
          <NoRowClick>
            <OrderButtons
              name={g.name}
              first={i === 0}
              last={i === groups.length - 1}
              busy={reorder.isPending}
              onMove={(by) => reorder.mutate({ ids: reordered(groups.map((x) => x.id), i, by) })}
            />
          </NoRowClick>
        );
      },
    },
    {
      header: 'Group',
      cell: (g) => (
        <span title={g.keywords.length ? `Search words: ${g.keywords.join(', ')}` : 'No search words'}>
          <strong>{g.name}</strong> {g.id === groupId ? <Badge tone="blue">Showing below</Badge> : null}
          <div className="muted">
            <span className="mono">{g.id}</span> · {kindLabel(g.kind)} picture
          </div>
        </span>
      ),
    },
    { header: 'In the app', cell: (g) => (g.visible ? <Badge tone="green">Shown</Badge> : <Badge tone="neutral">Hidden</Badge>) },
    { header: 'Electrician points', align: 'right', cell: (g) => <GroupPoints points={g.defaultPoints} /> },
    { header: 'Dealer points per box', align: 'right', cell: (g) => <GroupPoints points={g.dealerDefaultPoints} /> },
    { header: 'Products earning', align: 'right', cell: (g) => `${num(g.earningCount)} of ${num(g.productCount)}` },
    {
      header: '',
      align: 'right',
      cell: (g) => (
        <NoRowClick>
          <span className="row gap cu-actions">
            <Button small onClick={() => setGroupDialog(g)}>
              <Icon name="edit" /> Edit
            </Button>
            <Button small onClick={() => setPointsGroup(g)}>
              Points
            </Button>
            <Button
              small
              variant="danger"
              disabled={g.productCount > 0}
              onClick={() => setDeleting(g)}
              title={g.productCount > 0 ? "Only an empty group can be deleted. Move its products to another group, or hide the group." : 'Delete this group'}
            >
              <Icon name="trash" />
            </Button>
          </span>
        </NoRowClick>
      ),
    },
  ];

  const productColumns: Column<ProductRow>[] = [
    {
      header: 'Model no.',
      cell: (p) => (
        <>
          <span className="mono">{p.id}</span>
          <div className="muted">QR no. {p.qrNo}</div>
        </>
      ),
    },
    {
      header: 'Product',
      cell: (p) => (
        <span title={p.fullName}>
          {p.name}
          {p.series ? <div className="muted">{p.series}</div> : null}
        </span>
      ),
    },
    { header: 'Electrician points', align: 'right', cell: (p) => <ProductPoints effective={p.effectivePoints} own={p.points} /> },
    { header: 'Dealer points', align: 'right', cell: (p) => <ProductPoints effective={p.effectiveDealerPoints} own={p.dealerPoints} /> },
    { header: 'MRP', align: 'right', cell: (p) => inr(p.mrp) },
    {
      header: 'Status',
      cell: (p) => (
        <span className="cu-badges">
          {p.active ? <Badge tone="green">Active</Badge> : <Badge tone="neutral">Hidden</Badge>}
          {p.earnsPoints ? null : <Badge tone="amber">Earning off</Badge>}
        </span>
      ),
    },
    {
      header: 'Codes scanned',
      align: 'right',
      cell: (p) => (
        <span className="cu-codes">
          <span title="Product codes (inside the box) scanned, of those issued">
            Inside {num(p.codesUsed)} / {num(p.codesIssued)}
          </span>
          <span title="Box codes (on top) scanned, of those issued">
            Box {num(p.boxCodesUsed)} / {num(p.boxCodesIssued)}
          </span>
        </span>
      ),
    },
    {
      header: '',
      align: 'right',
      cell: (p) => (
        <Button small onClick={() => setProduct(p)}>
          <Icon name="edit" /> Edit
        </Button>
      ),
    },
  ];

  return (
    <>
      <PageHeader
        eyebrow="App customisation"
        title="Catalogue & points"
        subtitle="The product groups and products the app shows, and the points a scan earns. Electricians earn from the product code inside the box; dealers from the box code on top."
        actions={
          <>
            <Button onClick={() => setGroupDialog('new')}>
              <Icon name="plus" /> New group
            </Button>
            <Button variant="primary" onClick={() => setProduct('new')} disabled={groups.length === 0}>
              <Icon name="plus" /> New product
            </Button>
          </>
        }
      />
      {done ? (
        <Notice tone={done.tone}>
          <span>{done.text}</span>
          <Button small variant="ghost" onClick={() => setDone(null)}>
            Dismiss
          </Button>
        </Notice>
      ) : null}
      <div className="cu-rule">
        <Icon name="lock" />
        <span>
          <strong>Model numbers and QR numbers never change</strong> once saved, because printed codes depend on them. Products can't be
          deleted: switch one off to hide it.
        </span>
      </div>
      <ErrorBanner error={list.error} onRetry={() => void list.refetch()} />
      <ErrorBanner error={reorder.error} />
      {list.isPending ? (
        <Loading />
      ) : (
        <>
          <Card title="Product groups" actions={<span className="muted">In the app's order. Click a group to see its products.</span>}>
            <Table rows={groups} columns={groupColumns} rowKey={(g) => g.id} onRowClick={(g) => setGroupId(g.id)} empty="No product groups." />
          </Card>

          <Card
            title={group ? `Products in ${group.name}` : 'Products'}
            actions={
              <Select
                value={groupId}
                onChange={setGroupId}
                options={[{ value: '', label: 'Choose a group…' }, ...groups.map((g) => ({ value: g.id, label: g.name }))]}
              />
            }
          >
            {!groupId ? (
              <Empty>Choose a group, or click one above, to see its products.</Empty>
            ) : !products ? (
              list.isError ? null : <Loading />
            ) : (
              <Table rows={bySeries(products)} columns={productColumns} rowKey={(p) => p.id} empty="This group has no products yet." />
            )}
          </Card>
        </>
      )}

      {groupDialog ? (
        <GroupDialog group={groupDialog === 'new' ? null : groupDialog} groups={groups} onClose={() => setGroupDialog(null)} onDone={finish} />
      ) : null}
      {pointsGroup ? <GroupPointsDialog group={pointsGroup} onClose={() => setPointsGroup(null)} onDone={finish} /> : null}
      {deleting ? <DeleteGroupDialog group={deleting} onClose={() => setDeleting(null)} onDone={finish} /> : null}
      {product ? (
        <ProductDialog
          product={product === 'new' ? null : product}
          groups={groups}
          groupId={groupId || (groups[0]?.id ?? '')}
          onClose={() => setProduct(null)}
          onDone={(text) => finish(text)}
        />
      ) : null}
    </>
  );
}

// ------------------------------------------------------------------ a group's details

const NAME_MAX = 60;
const KEYWORDS_MAX = 20;
const KEYWORD_LENGTH = 30;

/** The id admin_create_group makes from a name: "LED Lights & Strips" → "led-lights-strips". */
function groupIdFor(name: string): string {
  return name
    .toLowerCase()
    .replace(/[^a-z]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 30)
    .replace(/^-+|-+$/g, '');
}

/** "a, b , ,c" → ["a", "b", "c"], lower-cased as the backend stores them. */
function keywordList(text: string): string[] {
  return text
    .split(',')
    .map((k) => k.trim().toLowerCase())
    .filter(Boolean);
}

function GroupDialog({ group, groups, onClose, onDone }: { group: GroupRow | null; groups: GroupRow[]; onClose: () => void; onDone: (text: string) => void }) {
  const [name, setName] = useState(group?.name ?? '');
  const [kind, setKind] = useState<ProductKind>(group?.kind ?? 'switch');
  const [keywordsText, setKeywordsText] = useState(group?.keywords.join(', ') ?? '');
  const [visible, setVisible] = useState(group?.visible ?? true);
  const create = useAction(adminApi.createGroup, (g) => onDone(`Created the group ${g.name}. Set its points, then add products to it.`));
  const update = useAction(adminApi.updateGroup, (g) => onDone(`Saved the group ${g.name}.`));
  const busy = create.isPending || update.isPending;

  const trimmed = name.trim();
  const keywords = keywordList(keywordsText);
  const newId = groupIdFor(trimmed);
  const keywordsBad = keywords.length > KEYWORDS_MAX || keywords.some((k) => k.length > KEYWORD_LENGTH);
  const nameProblem = !trimmed
    ? 'Enter a name.'
    : !group && newId.replace(/-/g, '').length < 2
      ? 'Use at least two letters in the name.'
      : !group && (newId === 'all' || groups.some((g) => g.id === newId))
        ? 'A group with this name already exists.'
        : // Its PDF is saved under its ID, so it can't be the All products catalogue's (the server
          // also refuses a brochure's).
          !group && newId === 'catalogue'
          ? 'This name is already used by the All products catalogue. Choose another.'
          : null;

  const changes: UpdateGroupArgs = { groupId: group?.id ?? '' };
  if (group) {
    if (trimmed !== group.name) changes.name = trimmed;
    if (kind !== group.kind) changes.kind = kind;
    if (keywords.join(',') !== group.keywords.join(',')) changes.keywords = keywords;
    if (visible !== group.visible) changes.visible = visible;
  }
  const changed = !group || Object.keys(changes).length > 1;

  return (
    <Dialog
      open
      title={group ? `Edit group: ${group.name}` : 'New product group'}
      onClose={() => {
        if (!busy) onClose();
      }}
      footer={
        <>
          <Button onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button
            variant="primary"
            disabled={nameProblem !== null || keywordsBad || !changed}
            loading={busy}
            onClick={() => (group ? update.mutate(changes) : create.mutate({ name: trimmed, kind, keywords, visible }))}
          >
            {group ? 'Save changes' : 'Create group'}
          </Button>
        </>
      }
    >
      <Field
        label="Name"
        value={name}
        onChange={setName}
        maxLength={NAME_MAX}
        required
        autoFocus
        error={trimmed ? (nameProblem ?? undefined) : undefined}
        hint={
          group ? (
            <>
              Its ID stays <span className="mono">{group.id}</span>: IDs never change.
            </>
          ) : newId ? (
            <>
              Its ID will be <span className="mono">{newId}</span>, which never changes, even if you rename the group.
            </>
          ) : (
            'Shown on the Products tab.'
          )
        }
      />
      <Select label="Picture" value={kind} onChange={setKind} options={KIND_OPTIONS} />
      <p className="field-hint cu-under">Which drawing the app uses for this group's products, until there are real photos.</p>
      <Field
        label="Search words"
        value={keywordsText}
        onChange={setKeywordsText}
        placeholder="e.g. switch, modular, 1 way"
        hint={`Separated by commas. Up to ${KEYWORDS_MAX}, ${KEYWORD_LENGTH} letters each.`}
        error={keywordsBad ? `Up to ${KEYWORDS_MAX} words, ${KEYWORD_LENGTH} letters each.` : undefined}
      />
      <ToggleField
        label="Shown in the app"
        checked={visible}
        onChange={setVisible}
        on="Shown on the Products tab"
        off="Hidden: the group and its products aren't listed (a scanned product still shows)"
      />
      {!group ? <p className="muted">New groups go last; reorder them in the list. Set its points with the Points button afterwards.</p> : null}
      <ErrorBanner error={create.error ?? update.error} />
    </Dialog>
  );
}

// ------------------------------------------------------------------ a group's points

function pointsNote(who: 'electrician' | 'dealer', group: GroupRow, points: number | null): { text: string; tone: Tone } {
  const codes = who === 'electrician' ? 'product codes (inside the box)' : 'box codes (on top)';
  const own = who === 'electrician' ? 'their own points' : 'their own dealer points';
  if (earns(points)) {
    return {
      tone: 'blue',
      text: `From the next scan, ${group.name} ${codes} credit ${who === 'dealer' ? 'the dealer ' : ''}${num(points)} points each, except products with ${own} or with earning switched off.`,
    };
  }
  return {
    tone: 'amber',
    text: `${points === null ? 'Clearing it' : 'Setting 0'} stops ${group.name} ${codes} earning, except products with ${own}.`,
  };
}

function GroupPointsDialog({ group, onClose, onDone }: { group: GroupRow; onClose: () => void; onDone: (text: string) => void }) {
  const [elText, setElText] = useState(pointsText(group.defaultPoints));
  const [dlText, setDlText] = useState(pointsText(group.dealerDefaultPoints));
  const save = useAction(adminApi.setGroupPoints, () => onDone(`Saved the points for ${group.name}.`));

  const points = parseWhole(elText, MAX_POINTS);
  const dealerPoints = parseWhole(dlText, MAX_POINTS);
  const changes: SetGroupPointsArgs = { categoryId: group.id };
  if (points !== undefined && points !== group.defaultPoints) changes.points = points;
  if (dealerPoints !== undefined && dealerPoints !== group.dealerDefaultPoints) changes.dealerPoints = dealerPoints;
  const valid = points !== undefined && dealerPoints !== undefined;
  const changed = valid && Object.keys(changes).length > 1;
  const bad = `Enter a whole number from 0 to ${num(MAX_POINTS)}, or leave it empty.`;
  const now = (p: number | null) => (p === null ? 'not set' : `${num(p)} points`);

  return (
    <Dialog
      open
      title={`Default points: ${group.name}`}
      onClose={() => {
        if (!save.isPending) onClose();
      }}
      footer={
        <>
          <Button onClick={onClose} disabled={save.isPending}>
            Cancel
          </Button>
          <Button variant="primary" disabled={!changed} loading={save.isPending} onClick={() => save.mutate(changes)}>
            Save points
          </Button>
        </>
      }
    >
      <Field
        label="Electrician points per scan"
        type="number"
        value={elText}
        onChange={setElText}
        autoFocus
        hint={`For the product code inside the box. Now: ${now(group.defaultPoints)}. Empty clears it.`}
        error={points === undefined ? bad : undefined}
      />
      <Field
        label="Dealer points per box"
        type="number"
        value={dlText}
        onChange={setDlText}
        hint={`For the box code on top, which only dealers scan. Now: ${now(group.dealerDefaultPoints)}. Empty clears it.`}
        error={dealerPoints === undefined ? bad : undefined}
      />
      {changes.points !== undefined ? <Notice tone={pointsNote('electrician', group, changes.points).tone}>{pointsNote('electrician', group, changes.points).text}</Notice> : null}
      {changes.dealerPoints !== undefined ? (
        <Notice tone={pointsNote('dealer', group, changes.dealerPoints).tone}>{pointsNote('dealer', group, changes.dealerPoints).text}</Notice>
      ) : null}
      {changed ? <p className="muted">Points already credited don't change.</p> : null}
      <ErrorBanner error={save.error} />
    </Dialog>
  );
}

// ------------------------------------------------------------------ deleting an empty group

function DeleteGroupDialog({ group, onClose, onDone }: { group: GroupRow; onClose: () => void; onDone: (text: string, tone?: Tone) => void }) {
  // Its uploaded catalogue PDF, if any, is removed with it, file and all.
  const pdfs = useData(['admin_list_pdfs'], adminApi.listPdfs);
  const file = pdfs.data?.groups.find((g) => g.groupId === group.id)?.file ?? null;
  const remove = useAction(() =>
    forgetAndDelete('catalogue', file?.path, async () => {
      if (file) await adminApi.clearGroupPdf({ groupId: group.id });
      await adminApi.deleteGroup({ groupId: group.id });
    }),
  );

  return (
    <Dialog
      open
      title={`Delete the group ${group.name}?`}
      onClose={() => {
        if (!remove.isPending) onClose();
      }}
      footer={
        <>
          <Button onClick={onClose} disabled={remove.isPending}>
            Cancel
          </Button>
          <Button
            variant="danger"
            loading={remove.isPending}
            disabled={pdfs.isPending}
            onClick={() =>
              remove.mutate(undefined, {
                onSuccess: (warning) => onDone(warning ?? `Deleted the group ${group.name}.`, warning ? 'amber' : 'green'),
              })
            }
          >
            Delete group
          </Button>
        </>
      }
    >
      <p>
        {group.name} has no products, so it can be deleted. It disappears from the app's Products tab
        {file ? ', and its uploaded catalogue PDF is deleted too' : ''}.
      </p>
      <p>
        To keep it but stop showing it, hide it instead. <strong>Deleting can't be undone.</strong>
      </p>
      <ErrorBanner error={pdfs.error ?? remove.error} />
    </Dialog>
  );
}
