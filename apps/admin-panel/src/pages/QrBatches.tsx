import './Customise.css';

import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Link } from 'react-router-dom';

import { useAction, useData, usePaged } from '@/api/hooks';
import { adminApi } from '@/api/ops';
import type { BatchDetail, BatchRow, ProductRow, QrSettings } from '@/api/types';
import { batchOn } from '@/lib/batches';
import { dateTime, num } from '@/lib/format';
import { earns } from '@/lib/points';
import { Badge, Button, Card, type Column, Dialog, ErrorBanner, Field, LoadMore, Loading, Notice, PageHeader, Select, Table, Toggle, useToast } from '@/ui';

/**
 * QR batches (ADR-0010 §3, ADR-0011, ADR-0013 §1, ADR-0014 §7, ADR-0026): generate printable QR
 * labels, list batches, open a batch's print sheets, or switch a batch off (its codes stop scanning)
 * and on again.
 *
 * Each box gets an electrician code inside, which only electricians scan. Dealers scan a carton code
 * on top: one per carton of the product's "units per carton" boxes, so a batch for N boxes has
 * ⌈N ÷ units⌉ of them (N when units is 1, as before ADR-0026). The On/Off switch covers both.
 *
 * ADR-0026 §2: new batches get the current code prefix (PAN unless changed); every batch keeps the
 * prefix it was made with, so printed codes always keep working.
 */

const MAX_COUNT = 2000;
/** A product's units per carton (ADR-0026): electrician QRs per dealer carton QR. */
const MAX_UNITS = 2000;

/** A whole number from 1 to 2,000, else undefined. */
function parseUnits(text: string): number | undefined {
  const t = text.trim();
  if (!/^\d+$/.test(t)) return undefined;
  const n = Number(t);
  return n >= 1 && n <= MAX_UNITS ? n : undefined;
}

/**
 * Generate with the QR ratio shown beside the Generate button. The ratio is always saved on the
 * product first (admin_update_product, audited), so the batch is issued with exactly the ratio the
 * admin confirmed, even if this page's product list is out of date. If saving works but generating
 * fails, `refresh` reloads the lists so the page shows the ratio that is now saved.
 */
async function generateWithRatio(
  a: { productId: string; count: number; unitsPerCarton: number },
  refresh: () => Promise<unknown>,
): Promise<BatchDetail> {
  await adminApi.updateProduct({ productId: a.productId, unitsPerCarton: a.unitsPerCarton });
  try {
    return await adminApi.generateBatch({ productId: a.productId, count: a.count });
  } catch (e) {
    await refresh();
    throw e;
  }
}

/** Dealer carton codes for `count` boxes, as qr.issue_batch makes them. */
const cartonsFor = (count: number, units: number) => Math.ceil(count / Math.max(1, units));

/** "200 electrician QRs → 10 dealer carton QRs". */
function ratioText(count: number, units: number): string {
  const cartons = cartonsFor(count, units);
  return `${num(count)} electrician ${count === 1 ? 'QR' : 'QRs'} → ${num(cartons)} dealer carton ${cartons === 1 ? 'QR' : 'QRs'}`;
}

/** "1 per box" or "1 per carton of 20". */
const perText = (units: number) => (units === 1 ? '1 per box' : `1 per carton of ${num(units)}`);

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

/** Why a product's codes don't earn, in plain words. `dealer`: its carton codes. */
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
        subtitle="Make printable QR labels for a product's boxes: an electrician code inside each box, and a dealer code on top of each carton. Print a batch's two sheets, or switch a batch off so its codes stop scanning (and on again)."
      />
      <GenerateCard />
      <BatchList />
      <PrefixCard />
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
  // The QR ratio sits beside Generate: prefilled from the product, and saved on it when changed.
  const [unitsText, setUnitsText] = useState('');
  const savedUnits = product?.unitsPerCarton ?? 1;
  const unitsInput = parseUnits(unitsText);
  const units = unitsInput ?? savedUnits;
  const ratioChanged = product !== undefined && unitsInput !== undefined && unitsInput !== savedUnits;
  const cartons = count === undefined ? undefined : cartonsFor(count, units);
  const settings = useData(['admin_get_qr_settings'], adminApi.getQrSettings);

  const qc = useQueryClient();
  const generate = useAction((a: { productId: string; count: number; unitsPerCarton: number }) => generateWithRatio(a, () => qc.invalidateQueries()), (batch) => {
    setMade(batch);
    setConfirming(false);
    setCountText('');
    toast.success(
      `Batch ${batch.batchId} generated`,
      `${ratioText(batch.count, batch.unitsPerCarton)} for ${batch.productId}. Open the two print sheets below.`,
    );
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
        Every box gets an <strong>electrician label</strong> inside (electricians scan it). Dealers scan a <strong>carton label</strong> on top.
        The <strong>QR ratio</strong> beside Generate says how many electrician QRs share one dealer QR (e.g. 20 switches in a carton = 20; 1 =
        one dealer QR per box). It's remembered for the product. Every label has its own code and can be scanned once. After generating, open
        the two print sheets.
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
        <Select
          label="Product"
          value={productId}
          onChange={(v) => {
            setProductId(v);
            const p = products.find((x) => x.id === v);
            setUnitsText(p ? String(p.unitsPerCarton) : '');
          }}
          options={productOptions}
        />
        <Field
          label="How many electrician QRs"
          type="number"
          value={countText}
          onChange={setCountText}
          placeholder={`1 to ${num(MAX_COUNT)}`}
          error={countText.trim() !== '' && count === undefined ? `Enter a whole number from 1 to ${num(MAX_COUNT)}.` : undefined}
        />
        <Field
          label="QR ratio: electrician QRs per 1 dealer QR"
          type="number"
          value={unitsText}
          onChange={setUnitsText}
          placeholder={product ? 'e.g. 20' : 'Choose a product'}
          error={product && unitsText.trim() !== '' && unitsInput === undefined ? `A whole number from 1 to ${num(MAX_UNITS)}.` : undefined}
        />
        <Button
          variant="primary"
          disabled={!product || count === undefined || unitsInput === undefined}
          onClick={() => {
            generate.reset();
            setConfirming(true);
          }}
        >
          Generate…
        </Button>
      </div>

      {product ? (
        <p className="cu-ratio">
          {count !== undefined ? <strong>{ratioText(count, units)}</strong> : <strong>Dealer carton QRs: {perText(units)}</strong>}
          <span className="muted">
            {' '}
            · ratio {num(units)} : 1 (1 dealer QR for every {num(units)} electrician {units === 1 ? 'QR' : 'QRs'})
            {ratioChanged ? ` · saved for ${product.id} when you generate (was ${num(savedUnits)} : 1)` : ''}
            {settings.data ? (
              <>
                {' '}
                · new codes start <span className="mono">{settings.data.prefix}-</span>
              </>
            ) : null}
          </span>
        </p>
      ) : null}
      <ErrorBanner error={list.error} onRetry={() => void list.refetch()} />
      {product && !earns(product.effectivePoints) ? (
        <Notice tone="amber">
          {product.id}'s product codes don't earn right now, because {whyNotEarning(product)}. Electricians would get nothing for scanning
          them until that's changed on the Catalogue &amp; points page.
        </Notice>
      ) : null}
      {product && earns(product.effectivePoints) && !earns(product.effectiveDealerPoints) ? (
        <Notice tone="amber">
          {product.id}'s carton codes don't earn dealers anything right now, because {whyNotEarning(product, true)}. Set dealer points on the
          Catalogue &amp; points page.
        </Notice>
      ) : null}
      {made ? (
        <Notice tone="green">
          <span>
            Batch <strong className="mono">{made.batchId}</strong> is ready for {num(made.count)} boxes of {made.productId}:{' '}
            {num(made.codes.length)} electrician labels and {num(made.boxCodes.length)} dealer carton labels ({perText(made.unitsPerCarton)}), codes
            starting <span className="mono">{made.prefix}-</span>.
          </span>
          <span className="row gap">
            <Link className="btn btn-primary btn-small" to={printPath(made.batchId)} target="_blank" rel="noopener noreferrer">
              Print electrician labels
            </Link>
            <Link className="btn btn-secondary btn-small" to={printPath(made.batchId, 'box')} target="_blank" rel="noopener noreferrer">
              Print dealer carton labels
            </Link>
            <Button small variant="ghost" onClick={() => setMade(null)}>
              Dismiss
            </Button>
          </span>
        </Notice>
      ) : null}

      {confirming && product && count !== undefined && cartons !== undefined ? (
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
                onClick={() =>
                  generate.mutate({ productId: product.id, count, unitsPerCarton: units })
                }
              >
                Generate for {num(count)} boxes
              </Button>
            </>
          }
        >
          <p>
            This makes labels for <strong>{num(count)} boxes</strong> of <strong>{product.id}</strong> {product.name}:{' '}
            <strong>{ratioText(count, units)}</strong>.
          </p>
          {ratioChanged ? (
            <Notice tone="amber">
              {product.id}'s QR ratio changes from {num(savedUnits)} : 1 to <strong>{num(units)} : 1</strong> and is kept for its next batches.
              Batches already made keep their own ratio. Dealer points are set per product, not per batch, so the dealer points of {product.id}{' '}
              apply to every dealer code not scanned yet, older batches included: check them in Catalogue &amp; points.
            </Notice>
          ) : null}
          <ul className="cu-list">
            <li>
              <strong>{num(count)} electrician labels</strong>, one inside each box. Each can be scanned once, by one electrician:{' '}
              {earns(product.effectivePoints) ? `right now that's ${num(product.effectivePoints)} points.` : 'right now it earns nothing.'}
            </li>
            <li>
              <strong>{num(cartons)} dealer carton labels</strong>, {units === 1 ? 'one on top of each box' : `one on top of each carton of ${num(units)} boxes`}.
              Each can be scanned once, by one dealer:{' '}
              {earns(product.effectiveDealerPoints) ? `right now that's ${num(product.effectiveDealerPoints)} points per carton.` : 'right now it earns nothing.'}
            </li>
          </ul>
          <p className="muted">
            A scan credits the points set at the time it's scanned.{' '}
            {units === 1
              ? 'Carton label #k goes on the box holding electrician label #k.'
              : `Carton label #1 goes on the carton holding boxes #1–${num(Math.min(units, count))}, #2 on the next ${num(units)}, and so on${count % units ? `; the last carton holds ${num(count % units)}` : ''}.`}
            {settings.data ? (
              <>
                {' '}
                Codes start <span className="mono">{settings.data.prefix}-</span>.
              </>
            ) : null}
          </p>
          {!earns(product.effectivePoints) || !earns(product.effectiveDealerPoints) ? (
            <Notice tone="amber">
              {!earns(product.effectivePoints) ? `Electrician labels earn nothing right now, because ${whyNotEarning(product)}. ` : ''}
              {!earns(product.effectiveDealerPoints) ? `Carton labels earn nothing right now, because ${whyNotEarning(product, true)}.` : ''}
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
      toast.success(`Batch ${b.batchId} is on`, `Its ${num(b.count)} electrician codes and ${num(b.cartonCount)} dealer carton codes scan again.`);
    } else {
      toast.success(`Batch ${b.batchId} is off`, `Its codes no longer scan. Switch it back on at any time.`);
    }
  });

  const columns: Column<BatchRow>[] = [
    {
      header: 'Batch',
      cell: (b) => (
        <>
          <span className="mono nowrap">{b.batchId}</span>
          <div className="muted" title="The prefix its codes start with">
            Codes <span className="mono">{b.prefix}-</span>
          </div>
        </>
      ),
    },
    {
      header: 'Product',
      cell: (b) => (
        <>
          <span className="mono">{b.productId}</span> {b.productName}
          {b.series ? <div className="muted">{b.series}</div> : null}
        </>
      ),
    },
    {
      header: 'Labels',
      align: 'right',
      cell: (b) => (
        <span className="cu-codes">
          <span title="Electrician labels: one inside each box">Electrician {num(b.count)}</span>
          <span title={`Dealer carton labels: ${perText(b.unitsPerCarton)}`}>
            Carton {num(b.cartonCount)}
            {b.unitsPerCarton > 1 ? ` (×${num(b.unitsPerCarton)})` : ''}
          </span>
        </span>
      ),
    },
    {
      header: 'Scanned',
      align: 'right',
      cell: (b) => (
        <span className="cu-codes">
          <span title="Electrician labels (inside the box) scanned by electricians">Electrician {num(b.used)}</span>
          <span title="Dealer carton labels (on top) scanned by dealers">Carton {num(b.boxUsed)}</span>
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
            Its <strong>{num(turningOff.count)} electrician codes</strong> and <strong>{num(turningOff.cartonCount)} dealer carton codes</strong> (
            {`${turningOff.productId} ${turningOff.productName}`}) stop scanning at once: anyone who scans one is told it's not valid.
          </p>
          <p>
            Codes already scanned stay scanned, and their points stay with the people who earned them: so far {num(turningOff.used)} electrician
            codes and {num(turningOff.boxUsed)} carton codes.
          </p>
          <p className="muted">You can switch it back on at any time, and the unscanned codes work again.</p>
          <ErrorBanner error={flip.error} />
        </Dialog>
      ) : null}
    </Card>
  );
}

// ------------------------------------------------------------------ code prefix (ADR-0026 §2)

/** What qr.set_prefix accepts (it also refuses `reserved`). */
const PREFIX = /^[A-Z]{2,4}$/;

function PrefixCard() {
  const settings = useData(['admin_get_qr_settings'], adminApi.getQrSettings);
  const [text, setText] = useState('');
  const [confirming, setConfirming] = useState(false);
  const toast = useToast();
  const save = useAction(adminApi.setQrPrefix, (s: QrSettings) => {
    setConfirming(false);
    setText('');
    toast.success(`New codes start ${s.prefix}-`, 'Batches already made keep their prefix, so their printed codes keep working.');
  });

  const s = settings.data;
  const next = text.trim().toUpperCase();
  const problem = !next
    ? null
    : !PREFIX.test(next)
      ? 'Use 2 to 4 capital letters, A to Z.'
      : s?.reserved.includes(next)
        ? `${next} starts IDs the app gives people or records. Choose another.`
        : next === s?.prefix
          ? `New codes already start ${next}-.`
          : null;

  const historyColumns: Column<QrSettings['history'][number]>[] = [
    { header: 'Prefix', cell: (h) => <span className="mono">{h.prefix}-</span> },
    { header: 'From', cell: (h) => <span className="nowrap">{dateTime(h.setAt)}</span> },
    { header: 'Set by', cell: (h) => (h.setBy === 'system' ? <span className="muted">Starting prefix</span> : h.setBy) },
  ];

  return (
    <Card title="Code prefix">
      <ErrorBanner error={settings.error} onRetry={() => void settings.refetch()} />
      {!s ? (
        settings.isError ? null : <Loading />
      ) : (
        <>
          <p style={{ marginTop: 0 }}>
            New batches get codes like <strong className="mono">{s.prefix}-7K2M-9QXA-3HBD</strong>. The QR on the label holds the same code.
          </p>
          <Notice tone="amber">
            <span>
              <span className="cu-line">
                <strong>Labels already printed keep working forever.</strong> Every batch keeps the prefix it was made with; changing it here
                only affects batches generated from now on.
              </span>
              <span className="cu-line">
                The app reads any 2 to 4 letter prefix, so no app update is needed. Avoid changing it often: boxes on the shelf will carry
                both prefixes for a while.
              </span>
            </span>
          </Notice>
          {s.inUse.length ? (
            <p className="muted">
              On printed labels:{' '}
              {s.inUse.map((u, i) => (
                <span key={u.prefix}>
                  {i ? ', ' : ''}
                  <span className="mono">{u.prefix}-</span> ({num(u.batches)} {u.batches === 1 ? 'batch' : 'batches'})
                </span>
              ))}
              .
            </p>
          ) : null}
          <form
            className="toolbar"
            onSubmit={(e) => {
              e.preventDefault();
              if (next && !problem) {
                save.reset();
                setConfirming(true);
              }
            }}
          >
            <Field
              label="New prefix"
              value={text}
              onChange={(v) => setText(v.toUpperCase())}
              maxLength={4}
              placeholder="e.g. PTN"
              hint={`2 to 4 letters. Not ${s.reserved.join(', ')}: those start IDs the app uses.`}
              error={problem ?? undefined}
            />
            <Button type="submit" disabled={!next || problem !== null}>
              Change prefix…
            </Button>
          </form>
          {s.history.length > 1 ? (
            <Table rows={s.history} columns={historyColumns} rowKey={(h) => `${h.prefix}-${h.setAt}`} />
          ) : null}
        </>
      )}

      {confirming && s && next && !problem ? (
        <Dialog
          open
          title={`Change the code prefix to ${next}-?`}
          onClose={() => {
            if (!save.isPending) setConfirming(false);
          }}
          footer={
            <>
              <Button onClick={() => setConfirming(false)} disabled={save.isPending}>
                Cancel
              </Button>
              <Button variant="primary" loading={save.isPending} onClick={() => save.mutate({ prefix: next })}>
                Change to {next}-
              </Button>
            </>
          }
        >
          <p>
            Batches generated from now on get codes starting <strong className="mono">{next}-</strong> instead of{' '}
            <strong className="mono">{s.prefix}-</strong>.
          </p>
          <p>
            Every batch already made keeps its prefix, so all labels already printed keep scanning as before. You can change it back at any
            time.
          </p>
          <ErrorBanner error={save.error} />
        </Dialog>
      ) : null}
    </Card>
  );
}
