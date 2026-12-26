import './QrPrint.css';

import { useQuery } from '@tanstack/react-query';
import QRCode from 'qrcode';
import { type ReactNode, useEffect, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';

import { ApiError } from '@/api/client';
import { adminApi } from '@/api/ops';
import type { BatchDetail } from '@/api/types';
import { batchOn } from '@/lib/batches';
import { num } from '@/lib/format';
import { Button, ErrorBanner, Icon, type IconName, Loading, Select } from '@/ui';

/**
 * A batch's QR labels as A4 print sheets (ADR-0011 §7, ADR-0013 §1, ADR-0014 §7, ADR-0026), rendered
 * without the sidebar. There are two sheets, chosen with ?sheet=: electrician labels (inside each
 * box; the default) and dealer carton labels (on top, one per carton of the batch's
 * `unitsPerCarton` boxes, so ⌈count ÷ units⌉ of them). Each label's QR encodes exactly the bare
 * code, e.g. "PAN-7100-000Z-ZAH0" (any 2–4 letter prefix since ADR-0026), which the app's scanner
 * reads (apps/mobile/src/utils/qr.ts). Carton label #k goes on the carton holding electrician
 * labels #(k−1)·units+1 to #k·units; with 1 unit per carton that's simply box #k. The browser's
 * Print can save a sheet as a PDF.
 *
 * Each label reads, top to bottom (ADR-0014 §7): the product code (P-101), the QR, who scans it and
 * its points ("Electrician / 25 pts", "Dealer / 10 pts", or just the role when it earns nothing
 * now), then the code itself. Its number #k sits small in the top corner. A carton label for more
 * than one box also says which boxes ("Boxes 21–40").
 */

/** A4 with 10 mm margins, for this sheet only: the element is in the page only while it's open. */
const PAGE_RULE = '@page { size: A4; margin: 10mm; }';

/** Codes drawn per step before yielding to the browser, so 2,000 labels don't freeze the tab. */
const CHUNK = 100;

type Cols = '3' | '4' | '5';
const COL_OPTIONS: { value: Cols; label: string }[] = [
  { value: '3', label: '3 (large)' },
  { value: '4', label: '4' },
  { value: '5', label: '5 (small)' },
];

type Sheet = 'product' | 'box';

/** Each sheet's heading, printed at the top of every page so the two can't be mixed up. */
const SHEETS: Record<Sheet, { tab: string; title: string; where: string; who: string; icon: IconName; file: string }> = {
  product: {
    tab: 'Electrician labels (inside each box)',
    title: 'Electrician labels',
    where: 'Inside each box',
    who: 'Electricians scan these',
    icon: 'qr',
    file: 'electrician labels',
  },
  box: {
    tab: 'Dealer carton labels (on top)',
    title: 'Dealer carton labels',
    where: 'Outside, on top of the box',
    who: 'Dealers scan these',
    icon: 'box',
    file: 'dealer carton labels',
  },
};

/** Where a carton label goes, for this batch's units per carton. */
function whereText(sheet: Sheet, units: number): string {
  if (sheet === 'product' || units <= 1) return SHEETS[sheet].where;
  return `On top of each carton of ${num(units)} boxes`;
}

/** "Boxes 21–40" for carton label #k (0-based i), or null when each carton is one box. */
function boxesText(i: number, units: number, count: number): string | null {
  if (units <= 1) return null;
  const first = i * units + 1;
  const last = Math.min(count, (i + 1) * units);
  return first === last ? `Box ${num(first)}` : `Boxes ${num(first)}–${num(last)}`;
}

/** The label's top line and caption. Batches from before ADR-0014's backend have no `label`. */
function labelText(b: BatchDetail, sheet: Sheet): { product: string; caption: string } {
  const kind = sheet === 'box' ? b.label?.box : b.label?.product;
  return {
    product: b.label?.productCode ?? b.productId,
    caption: kind?.caption ?? (sheet === 'box' ? 'Dealer' : 'Electrician'),
  };
}

/** One QR image, as an SVG data URL. Error correction M; a 2-module margin plus the label's padding. */
async function qrImage(code: string): Promise<string> {
  const svg = await QRCode.toString(code, { type: 'svg', errorCorrectionLevel: 'M', margin: 2 });
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

/**
 * Draws the codes' QR images a chunk at a time; `images` grows as they're drawn. Images are only
 * returned for the codes they were drawn from: right after switching sheets, the other sheet's
 * images (same count) must never show, or count as ready, under this sheet's codes.
 */
function useQrImages(codes: string[] | null) {
  const [drawn, setDrawn] = useState<{ codes: string[] | null; images: string[] }>({ codes: null, images: [] });
  const [error, setError] = useState<unknown>(null);

  useEffect(() => {
    if (!codes) return;
    let cancelled = false;
    setDrawn({ codes, images: [] });
    setError(null);
    void (async () => {
      const images: string[] = [];
      try {
        for (let i = 0; i < codes.length; i += CHUNK) {
          images.push(...(await Promise.all(codes.slice(i, i + CHUNK).map(qrImage))));
          if (cancelled) return;
          setDrawn({ codes, images: [...images] });
          await new Promise((resolve) => setTimeout(resolve, 0));
        }
      } catch (e) {
        if (!cancelled) setError(e);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [codes]);

  return { images: drawn.codes === codes ? drawn.images : [], error };
}

/** `items` in rows of `n`. */
function rowsOf<T>(items: T[], n: number): T[][] {
  const rows: T[][] = [];
  for (let i = 0; i < items.length; i += n) rows.push(items.slice(i, i + n));
  return rows;
}

export function QrPrintPage() {
  const { batchId = '' } = useParams();
  const [params, setParams] = useSearchParams();
  const sheet: Sheet = params.get('sheet') === 'box' ? 'box' : 'product';
  const q = useQuery({
    queryKey: ['admin_get_qr_batch', { batchId }],
    queryFn: () => adminApi.getBatch({ batchId }),
    // Opening a sheet is written to the activity log and counts against usage limits: fetch it
    // once per visit, never again in the background. Both sheets come from this one read.
    staleTime: Infinity,
  });
  const batch = q.data;
  const on = batch ? batchOn(batch) : false;
  const codes = batch && on ? (sheet === 'box' ? batch.boxCodes : batch.codes) : null;
  const { images, error } = useQrImages(codes);
  const [cols, setCols] = useState<Cols>('4');
  const s = SHEETS[sheet];

  const total = codes?.length ?? 0;
  const ready = total > 0 && images.length === total;

  // "Save as PDF" names the file after the page title.
  useEffect(() => {
    if (!batch) return;
    const before = document.title;
    document.title = `Pantan ${s.file} ${batch.batchId} ${batch.productId}`;
    return () => {
      document.title = before;
    };
  }, [batch, s.file]);

  let content: ReactNode;
  if (q.isPending) {
    content = <Loading />;
  } else if (q.isError) {
    content =
      q.error instanceof ApiError && q.error.code === 'NOT_FOUND' ? (
        <div className="card">
          <h2>No such batch</h2>
          <p className="muted">There's no QR batch {batchId}. Check the link, or go back to the batch list.</p>
        </div>
      ) : (
        <ErrorBanner error={q.error} onRetry={() => void q.refetch()} />
      );
  } else if (!on) {
    content = (
      <div className="qrp-void" role="alert">
        <h1>This batch is switched off</h1>
        <p>
          Its {num(q.data.count)} electrician codes and {num(q.data.cartonCount ?? q.data.boxCodes.length)} dealer carton codes don't scan right
          now: scanning one says it's not valid.
          Don't print or hand out these labels while it's off.
        </p>
        <p>
          To print them, switch the batch on again on the <Link to="/qr-batches">QR batches</Link> page, then reopen this sheet.
        </p>
      </div>
    );
  } else {
    const n = Number(cols);
    const list = codes ?? [];
    const text = labelText(q.data, sheet);
    const units = sheet === 'box' ? (q.data.unitsPerCarton ?? 1) : 1;
    content = (
      <>
        <ErrorBanner error={error} />
        <div className="qrp-paper">
          <table className={`qrp-sheet qrp-sheet-${sheet} qrp-cols-${cols}`}>
            <thead>
              <tr>
                <th colSpan={n}>
                  <div className={`qrp-heading qrp-heading-${sheet}`}>
                    <span className="qrp-heading-kind">
                      <Icon name={s.icon} className="qrp-heading-icon" />
                      {s.title}
                    </span>
                    <span className="qrp-heading-where">
                      <strong>{whereText(sheet, units)}</strong>
                      <span>{s.who}</span>
                    </span>
                    <span className="qrp-heading-batch">
                      <strong>
                        <span className="mono">{q.data.productId}</span>
                        {q.data.productName ? ` ${q.data.productName}` : ''}
                      </strong>
                      <span>
                        Batch <span className="mono">{q.data.batchId}</span> · #1–{num(list.length)}
                      </span>
                    </span>
                  </div>
                </th>
              </tr>
            </thead>
            <tbody>
              {rowsOf(images, n).map((row, r) => (
                <tr key={r}>
                  {row.map((src, c) => {
                    const i = r * n + c;
                    const boxes = boxesText(i, units, q.data.count);
                    return (
                      <td key={list[i]}>
                        <div className="qrp-label">
                          <div className="qrp-top">
                            <span className="qrp-product">{text.product}</span>
                            <span className="qrp-num">#{i + 1}</span>
                          </div>
                          <img className="qrp-qr" src={src} alt={list[i]} />
                          <div className="qrp-caption">{text.caption}</div>
                          <div className="qrp-code">{list[i]}</div>
                          {boxes ? <div className="qrp-boxes">{boxes}</div> : null}
                        </div>
                      </td>
                    );
                  })}
                  {row.length < n ? <td colSpan={n - row.length} /> : null}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </>
    );
  }

  return (
    <div className="qrp-page">
      <style>{PAGE_RULE}</style>
      <div className="qrp-toolbar no-print">
        <div className="qrp-row">
          <Link to="/qr-batches">← Back to batches</Link>
          {batch ? (
            <span>
              Batch <strong className="mono">{batch.batchId}</strong> · <span className="mono">{batch.productId}</span> · {num(batch.count)}{' '}
              boxes
              {(batch.unitsPerCarton ?? 1) > 1 ? ` · ${num(batch.boxCodes.length)} cartons of ${num(batch.unitsPerCarton)}` : ''}
            </span>
          ) : null}
          <span className="grow" />
          {codes ? (
            <label className="row gap">
              Labels per row
              <Select value={cols} onChange={setCols} options={COL_OPTIONS} />
            </label>
          ) : null}
        </div>
        {batch && on ? (
          <div className="qrp-tabs" role="tablist" aria-label="Which labels">
            {(['product', 'box'] as const).map((k) => (
              <button
                key={k}
                type="button"
                role="tab"
                aria-selected={k === sheet}
                className={k === sheet ? 'qrp-tab qrp-tab-on' : 'qrp-tab'}
                onClick={() => setParams(k === 'box' ? { sheet: 'box' } : {}, { replace: true })}
              >
                <Icon name={SHEETS[k].icon} />
                {SHEETS[k].tab} · {num(k === 'box' ? batch.boxCodes.length : batch.codes.length)}
              </button>
            ))}
          </div>
        ) : null}
        {codes ? (
          <div className="qrp-row">
            <span className="qrp-hint">
              Print both sheets.{' '}
              {batch && (batch.unitsPerCarton ?? 1) > 1
                ? `Electrician labels go inside each box; dealer carton labels go on top of each carton of ${num(batch.unitsPerCarton)} boxes. Carton label #1 goes on the carton holding boxes #1–${num(Math.min(batch.unitsPerCarton, batch.count))}, #2 on the next ${num(batch.unitsPerCarton)}, and so on; each carton label says which boxes.`
                : 'Electrician labels go inside each box; dealer labels go on top. Label #k on one sheet goes on the same box as #k on the other.'}{' '}
              In the print window choose A4, scale 100% (Default), and turn off Headers and footers. Choose "Save as PDF" to keep a copy.
            </span>
            <span className="muted nowrap">{ready ? `${num(total)} labels ready` : `Drawing labels… ${num(images.length)} of ${num(total)}`}</span>
            <Button variant="primary" disabled={!ready} onClick={() => window.print()}>
              Print {s.file}
            </Button>
          </div>
        ) : null}
      </div>
      {content}
    </div>
  );
}
