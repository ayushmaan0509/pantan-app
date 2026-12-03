import './Customise.css';

import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Link } from 'react-router-dom';

import { useAction, usePaged } from '@/api/hooks';
import { adminApi } from '@/api/ops';
import type { BatchDetail, BatchRow, ProductRow } from '@/api/types';
import { dateTime, num } from '@/lib/format';
import { earns } from '@/lib/points';
import { Badge, Button, Card, type Column, Dialog, ErrorBanner, Field, LoadMore, Loading, Notice, PageHeader, Select, Table } from '@/ui';

/**
 * QR batches (ADR-0010 §3, ADR-0011, ADR-0013 §1): generate printable QR labels, list batches, open
 * a batch's print sheets, or void a batch so its codes stop working.
 *
 * Each box gets two labels: a product code inside, which only electricians scan, and a box code on
 * top, which only dealers scan. A batch for N boxes has N of each; box code #k goes on the box whose
 * product carries product code #k. Voiding a batch voids both.
 */

const MAX_COUNT = 2000;

const printPath = (batchId: string, sheet?: 'box') =>
  `/qr-batches/${encodeURIComponent(batchId)}/print${sheet ? `?sheet=${sheet}` : ''}`;

/** A whole number from 1 to 2,000, else undefined. */
function parseCount(text: string): number | undefined {
  const t = text.trim();
  if (!/^\d+$/.test(t)) return undefined;
  const n = Number(t);
  return n >= 1 && n <= MAX_COUNT ? n : undefined;
}

/** Every group, plus the chosen group's products. The last result stays on screen while the next group loads. */
function useProductList(groupId: string) {
  return useQuery({
    queryKey: ['admin_list_products', groupId ? { groupId } : {}],
    queryFn: () => adminApi.listProducts(groupId ? { groupId } : {}),
    placeholderData: keepPreviousData,
  });
}

/** Why a product's codes don't earn, in plain words. `dealer`: its box codes. */
function whyNotEarning(p: ProductRow, dealer = false): string {
  if (!p.active) return "it's switched off (hidden from the app)";
  if (!p.earnsPoints) return 'earning is switched off for it';
  return dealer ? 'no dealer points are set for it or its group' : 'no points are set for it or its group';
}

export function QrBatchesPage() {
  return (
    <>
      <PageHeader
        title="QR batches"
        subtitle="Make printable QR labels for a product's boxes: a product code inside each box for the electrician, and a box code on top for the dealer. Print a batch's two sheets, or void a batch so its codes stop working."
      />
      <GenerateCard />
      <BatchList />
    </>
  );
}

// ------------------------------------------------------------------ generate

function GenerateCard() {
  const [groupId, setGroupId] = useState('');
  const [productId, setProductId] = useState('');
  const [countText, setCountText] = useState('');
  const [confirming, setConfirming] = useState(false);
  const [made, setMade] = useState<BatchDetail | null>(null);

  const list = useProductList(groupId);
  const groups = list.data?.groups ?? [];
  const products = groupId && !list.isPlaceholderData ? (list.data?.products ?? []) : [];
  const product = products.find((p) => p.id === productId);

  const count = parseCount(countText);

  const generate = useAction(adminApi.generateBatch, (batch) => {
    setMade(batch);
    setConfirming(false);
    setCountText('');
  });

  const productOptions = !groupId
    ? [{ value: '', label: 'Choose a group first' }]
    : list.isPlaceholderData
      ? [{ value: '', label: 'Loading products…' }]
      : [
          { value: '', label: 'Choose a product…' },
          ...products.map((p) => ({
            value: p.id,
            label: `${p.id} · ${p.name} (${earns(p.effectivePoints) ? `${num(p.effectivePoints)} pts` : "doesn't earn"} · dealer ${earns(p.effectiveDealerPoints) ? `${num(p.effectiveDealerPoints)} pts` : 'none'})`,
          })),
        ];

  return (
    <Card title="Generate QR labels">
      <p className="muted" style={{ marginTop: 0, marginBottom: 12 }}>
        Each box needs two labels: a <strong>product label</strong> inside the box (electricians scan it) and a <strong>box label</strong>{' '}
        on top (dealers scan it). Every label has its own code and can be scanned once. After generating, open the two print sheets.
      </p>
      <div className="toolbar">
        <Select
          label="Group"
          value={groupId}
          onChange={(v) => {
            setGroupId(v);
            setProductId('');
          }}
          options={[{ value: '', label: 'Choose a group…' }, ...groups.map((g) => ({ value: g.id, label: g.name }))]}
        />
        <Select label="Product" value={productId} onChange={setProductId} options={productOptions} />
        <Field
          label="How many boxes"
          type="number"
          value={countText}
          onChange={setCountText}
          placeholder={`1 to ${num(MAX_COUNT)}`}
          error={countText.trim() !== '' && count === undefined ? `Enter a whole number from 1 to ${num(MAX_COUNT)}.` : undefined}
        />
        <Button
          variant="primary"
          disabled={!product || count === undefined}
          onClick={() => {
            generate.reset();
            setConfirming(true);
          }}
        >
          Generate…
        </Button>
      </div>

      <ErrorBanner error={list.error} onRetry={() => void list.refetch()} />
      {product && !earns(product.effectivePoints) ? (
        <Notice tone="amber">
          {product.id}'s product codes don't earn right now, because {whyNotEarning(product)}. Electricians would get nothing for scanning
          them until that's changed on the Catalogue &amp; points page.
        </Notice>
      ) : null}
      {product && earns(product.effectivePoints) && !earns(product.effectiveDealerPoints) ? (
        <Notice tone="amber">
          {product.id}'s box codes don't earn dealers anything right now, because {whyNotEarning(product, true)}. Set dealer points on the
          Catalogue &amp; points page.
        </Notice>
      ) : null}
      {made ? (
        <Notice tone="green">
          <span>
            Batch <strong className="mono">{made.batchId}</strong> is ready for {num(made.count)} boxes of {made.productId}:{' '}
            {num(made.codes.length)} product labels and {num(made.boxCodes.length)} box labels.
          </span>
          <span className="row gap">
            <Link to={printPath(made.batchId)} target="_blank" rel="noopener noreferrer">
              Print product labels
            </Link>
            <Link to={printPath(made.batchId, 'box')} target="_blank" rel="noopener noreferrer">
              Print box labels
            </Link>
          </span>
        </Notice>
      ) : null}

      {confirming && product && count !== undefined ? (
        <Dialog
          open
          title="Generate QR labels?"
          onClose={() => setConfirming(false)}
          footer={
            <>
              <Button onClick={() => setConfirming(false)} disabled={generate.isPending}>
                Cancel
              </Button>
              <Button
                variant="primary"
                loading={generate.isPending}
                onClick={() => generate.mutate({ productId: product.id, count })}
              >
                Generate for {num(count)} boxes
              </Button>
            </>
          }
        >
          <p>
            This makes labels for <strong>{num(count)} boxes</strong> of <strong>{product.id}</strong> {product.name}:
          </p>
          <ul className="cu-list">
            <li>
              <strong>{num(count)} product labels</strong>, inside the box. Each can be scanned once, by one electrician:{' '}
              {earns(product.effectivePoints) ? `right now that's ${num(product.effectivePoints)} points.` : 'right now it earns nothing.'}
            </li>
            <li>
              <strong>{num(count)} box labels</strong>, on top of the box. Each can be scanned once, by one dealer:{' '}
              {earns(product.effectiveDealerPoints) ? `right now that's ${num(product.effectiveDealerPoints)} points.` : 'right now it earns nothing.'}
            </li>
          </ul>
          <p className="muted">A scan credits the points set at the time it's scanned. Box label #k goes on the box holding product label #k.</p>
          {!earns(product.effectivePoints) || !earns(product.effectiveDealerPoints) ? (
            <Notice tone="amber">
              {!earns(product.effectivePoints) ? `Product labels earn nothing right now, because ${whyNotEarning(product)}. ` : ''}
              {!earns(product.effectiveDealerPoints) ? `Box labels earn nothing right now, because ${whyNotEarning(product, true)}.` : ''}
            </Notice>
          ) : null}
          <ErrorBanner error={generate.error} />
        </Dialog>
      ) : null}
    </Card>
  );
}

// ------------------------------------------------------------------ batch list

function BatchList() {
  const [typed, setTyped] = useState('');
  const [productId, setProductId] = useState('');
  const [voiding, setVoiding] = useState<BatchRow | null>(null);

  const list = usePaged(['admin_list_qr_batches', { productId }], (cursor) =>
    adminApi.listBatches({ productId: productId || undefined, cursor }),
  );
  const voidBatch = useAction(adminApi.voidBatch, () => setVoiding(null));

  const columns: Column<BatchRow>[] = [
    { header: 'Batch', cell: (b) => <span className="mono nowrap">{b.batchId}</span> },
    {
      header: 'Product',
      cell: (b) => (
        <>
          <span className="mono">{b.productId}</span> {b.productName}
          {b.series ? <div className="muted">{b.series}</div> : null}
        </>
      ),
    },
    { header: 'Boxes', align: 'right', cell: (b) => num(b.count) },
    {
      header: 'Product codes scanned',
      align: 'right',
      cell: (b) => <span title="Product labels (inside the box) scanned by electricians">{num(b.used)}</span>,
    },
    {
      header: 'Box codes scanned',
      align: 'right',
      cell: (b) => <span title="Box labels (on top) scanned by dealers">{num(b.boxUsed)}</span>,
    },
    { header: 'Created', cell: (b) => dateTime(b.createdAt) },
    { header: 'Created by', cell: (b) => b.createdBy ?? '—' },
    {
      header: 'Status',
      cell: (b) =>
        b.voided ? (
          <span title={b.voidedAt ? `Voided ${dateTime(b.voidedAt)}` : undefined}>
            <Badge tone="red">Voided</Badge>
          </span>
        ) : (
          <Badge tone="green">Active</Badge>
        ),
    },
    {
      header: '',
      align: 'right',
      cell: (b) => (
        <div className="row gap" style={{ justifyContent: 'flex-end' }}>
          {b.voided ? (
            <Button small disabled title="A voided batch can't be printed">
              Print
            </Button>
          ) : (
            <Link className="btn btn-secondary btn-small" to={printPath(b.batchId)} target="_blank" rel="noopener noreferrer">
              Print
            </Link>
          )}
          <Button
            small
            variant="danger"
            disabled={b.voided}
            onClick={() => {
              voidBatch.reset();
              setVoiding(b);
            }}
          >
            Void
          </Button>
        </div>
      ),
    },
  ];

  return (
    <Card title="Batches" actions={<span className="muted">Newest first</span>}>
      <form
        className="toolbar"
        onSubmit={(e) => {
          e.preventDefault();
          setProductId(typed.trim().toUpperCase());
        }}
      >
        <Field label="Product model number" value={typed} onChange={setTyped} placeholder="e.g. P-101" maxLength={20} />
        <Button type="submit">Filter</Button>
        {productId ? (
          <Button
            variant="ghost"
            onClick={() => {
              setTyped('');
              setProductId('');
            }}
          >
            Show all
          </Button>
        ) : null}
      </form>

      <ErrorBanner error={list.error} onRetry={() => void list.refetch()} />
      {list.isPending ? (
        <Loading />
      ) : list.isError && list.items.length === 0 ? null : (
        <>
          <Table
            rows={list.items}
            columns={columns}
            rowKey={(b) => b.batchId}
            empty={productId ? `No batches for ${productId}.` : 'No batches yet.'}
          />
          <LoadMore hasMore={list.hasNextPage} loading={list.isFetchingNextPage} onClick={() => void list.fetchNextPage()} />
        </>
      )}

      {voiding ? (
        <Dialog
          open
          title={`Void batch ${voiding.batchId}?`}
          onClose={() => setVoiding(null)}
          footer={
            <>
              <Button onClick={() => setVoiding(null)} disabled={voidBatch.isPending}>
                Cancel
              </Button>
              <Button variant="danger" loading={voidBatch.isPending} onClick={() => voidBatch.mutate({ batchId: voiding.batchId })}>
                Void batch
              </Button>
            </>
          }
        >
          <p>
            All <strong>{num(voiding.count)} product codes</strong> and <strong>{num(voiding.count)} box codes</strong> in this batch
            ({`${voiding.productId} ${voiding.productName}`}) stop working immediately. Anyone who scans one is told it's no longer valid.
          </p>
          <p>
            Points already credited from this batch stay with the people who scanned them: so far {num(voiding.used)} product codes and{' '}
            {num(voiding.boxUsed)} box codes.
          </p>
          <p>
            <strong>This can't be undone.</strong>
          </p>
          <ErrorBanner error={voidBatch.error} />
        </Dialog>
      ) : null}
    </Card>
  );
}
