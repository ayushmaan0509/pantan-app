import './Customise.css';

import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Link } from 'react-router-dom';

import { useAction, usePaged } from '@/api/hooks';
import { adminApi } from '@/api/ops';
import type { BatchDetail, BatchRow, ProductRow } from '@/api/types';
import { batchOn } from '@/lib/batches';
import { dateTime, num } from '@/lib/format';
import { earns } from '@/lib/points';
import { Badge, Button, Card, type Column, Dialog, ErrorBanner, Field, LoadMore, Loading, Notice, PageHeader, Select, Table, Toggle, useToast } from '@/ui';

/**
 * QR batches (ADR-0010 §3, ADR-0011, ADR-0013 §1, ADR-0014 §7): generate printable QR labels, list
 * batches, open a batch's print sheets, or switch a batch off (its codes stop scanning) and on again.
 *
 * Each box gets two labels: a product code inside, which only electricians scan, and a box code on
 * top, which only dealers scan. A batch for N boxes has N of each; box code #k goes on the box whose
 * product carries product code #k. The On/Off switch covers both.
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
        subtitle="Make printable QR labels for a product's boxes: a product code inside each box for the electrician, and a box code on top for the dealer. Print a batch's two sheets, or switch a batch off so its codes stop scanning (and on again)."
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
  const toast = useToast();

  const list = useProductList(groupId);
  const groups = list.data?.groups ?? [];
  const products = groupId && !list.isPlaceholderData ? (list.data?.products ?? []) : [];
  const product = products.find((p) => p.id === productId);

  const count = parseCount(countText);

  const generate = useAction(adminApi.generateBatch, (batch) => {
    setMade(batch);
    setConfirming(false);
    setCountText('');
    toast.success(`Batch ${batch.batchId} generated`, `${num(batch.count)} boxes of ${batch.productId}. Open the two print sheets below.`);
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
            <Link className="btn btn-primary btn-small" to={printPath(made.batchId)} target="_blank" rel="noopener noreferrer">
              Print product labels
            </Link>
            <Link className="btn btn-secondary btn-small" to={printPath(made.batchId, 'box')} target="_blank" rel="noopener noreferrer">
              Print box labels
            </Link>
            <Button small variant="ghost" onClick={() => setMade(null)}>
              Dismiss
            </Button>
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
  const [turningOff, setTurningOff] = useState<BatchRow | null>(null);
  const toast = useToast();

  const list = usePaged(['admin_list_qr_batches', { productId }], (cursor) =>
    adminApi.listBatches({ productId: productId || undefined, cursor }),
  );
  const flip = useAction(adminApi.setBatchActive, (b) => {
    setTurningOff(null);
    if (batchOn(b)) {
      toast.success(`Batch ${b.batchId} is on`, `Its ${num(b.count)} product codes and ${num(b.count)} box codes scan again.`);
    } else {
      toast.success(`Batch ${b.batchId} is off`, `Its codes no longer scan. Switch it back on at any time.`);
    }
  });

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
      header: 'Scanned',
      align: 'right',
      cell: (b) => (
        <span className="cu-codes">
          <span title="Product labels (inside the box) scanned by electricians">Inside {num(b.used)}</span>
          <span title="Box labels (on top) scanned by dealers">Box {num(b.boxUsed)}</span>
        </span>
      ),
    },
    {
      header: 'Created',
      cell: (b) => (
        <>
          <div className="nowrap">{dateTime(b.createdAt)}</div>
          {b.createdBy ? <div className="muted">{b.createdBy}</div> : null}
        </>
      ),
    },
    {
      header: 'Scanning',
      cell: (b) => {
        const on = batchOn(b);
        const busy = flip.isPending && flip.variables?.batchId === b.batchId;
        return (
          <label className="cu-inline-toggle" title={!on && b.voidedAt ? `Switched off ${dateTime(b.voidedAt)}` : undefined}>
            <Toggle
              checked={on}
              disabled={busy}
              label={on ? `Batch ${b.batchId} is on: switch off` : `Batch ${b.batchId} is off: switch on`}
              onChange={(next) => {
                flip.reset();
                if (next) flip.mutate({ batchId: b.batchId, active: true });
                else setTurningOff(b);
              }}
            />
            {on ? <Badge tone="green">On</Badge> : <Badge tone="red">Off</Badge>}
          </label>
        );
      },
    },
    {
      header: '',
      align: 'right',
      cell: (b) =>
        batchOn(b) ? (
          <Link className="btn btn-secondary btn-small" to={printPath(b.batchId)} target="_blank" rel="noopener noreferrer">
            Print
          </Link>
        ) : (
          <Button small disabled title="Switch the batch on to print its labels">
            Print
          </Button>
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
      {!turningOff ? <ErrorBanner error={flip.error} /> : null}
      {list.isPending ? (
        <Loading />
      ) : list.isError && list.items.length === 0 ? null : (
        <>
          <Table
            rows={list.items}
            columns={columns}
            rowKey={(b) => b.batchId}
            empty={productId ? `No batches for ${productId}.` : 'No batches yet. Generate one above.'}
          />
          <LoadMore hasMore={list.hasNextPage} loading={list.isFetchingNextPage} onClick={() => void list.fetchNextPage()} />
        </>
      )}

      {turningOff ? (
        <Dialog
          open
          title={`Switch off batch ${turningOff.batchId}?`}
          onClose={() => {
            if (!flip.isPending) setTurningOff(null);
          }}
          footer={
            <>
              <Button onClick={() => setTurningOff(null)} disabled={flip.isPending}>
                Cancel
              </Button>
              <Button variant="danger" loading={flip.isPending} onClick={() => flip.mutate({ batchId: turningOff.batchId, active: false })}>
                Switch off
              </Button>
            </>
          }
        >
          <p>
            Its <strong>{num(turningOff.count)} product codes</strong> and <strong>{num(turningOff.count)} box codes</strong> (
            {`${turningOff.productId} ${turningOff.productName}`}) stop scanning at once: anyone who scans one is told it's not valid.
          </p>
          <p>
            Codes already scanned stay scanned, and their points stay with the people who earned them: so far {num(turningOff.used)} product
            codes and {num(turningOff.boxUsed)} box codes.
          </p>
          <p className="muted">You can switch it back on at any time, and the unscanned codes work again.</p>
          <ErrorBanner error={flip.error} />
        </Dialog>
      ) : null}
    </Card>
  );
}
